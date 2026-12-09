import { PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { GachaPackLog, GachaUsageService, PLAYER_TOKEN_KEY } from './gacha-usage.service';
import { SupabaseService } from './supabase.service';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const pack = (over: Partial<GachaPackLog> = {}): GachaPackLog => ({
  drawId: 'draw-0001', packType: 'all', groupId: null, memberIds: [uuid(1), uuid(2)], newCards: 2, saved: true, goals: [], ...over,
});

describe('GachaUsageService (IDOL-396)', () => {
  let rpc: jasmine.Spy;
  const create = (platform = 'browser') => {
    TestBed.configureTestingModule({
      providers: [{ provide: SupabaseService, useValue: { client: { rpc } } }, { provide: PLATFORM_ID, useValue: platform }],
    });
    return TestBed.inject(GachaUsageService);
  };

  beforeEach(() => {
    localStorage.removeItem(PLAYER_TOKEN_KEY);
    rpc = jasmine.createSpy('rpc').and.resolveTo({ data: true, error: null });
  });
  afterEach(() => localStorage.removeItem(PLAYER_TOKEN_KEY));

  it('logs a pack with one stable player token per browser', () => {
    const service = create();
    service.logPack(pack());
    service.logPack(pack({ drawId: 'draw-0002', packType: 'group', groupId: uuid(9), goals: ['members:25'] }));
    expect(rpc).toHaveBeenCalledTimes(2);
    const [name, first] = rpc.calls.argsFor(0);
    const second = rpc.calls.argsFor(1)[1];
    expect(name).toBe('log_gacha_pack');
    expect(first).toEqual({
      p_browser_token: localStorage.getItem(PLAYER_TOKEN_KEY), p_draw_id: 'draw-0001', p_pack_type: 'all', p_group_id: null,
      p_member_ids: [uuid(1), uuid(2)], p_new_cards: 2, p_saved: true, p_goals: [],
    });
    expect(first.p_browser_token).toMatch(/^[0-9a-f-]{36}$/);
    expect(second.p_browser_token).toBe(first.p_browser_token);
    expect([second.p_pack_type, second.p_group_id, second.p_goals]).toEqual(['group', uuid(9), ['members:25']]);
  });

  it('reuses a stored token and drops ids that are not member uuids', () => {
    localStorage.setItem(PLAYER_TOKEN_KEY, uuid(7));
    create().logPack(pack({ memberIds: [uuid(1), 'not-a-uuid'], newCards: 2 }));
    const args = rpc.calls.argsFor(0)[1];
    expect(args.p_browser_token).toBe(uuid(7));
    expect(args.p_member_ids).toEqual([uuid(1)]);
    expect(args.p_new_cards).toBe(1);
  });

  it('does nothing on the server, or for a pack without member ids', () => {
    create('server').logPack(pack());
    TestBed.resetTestingModule();
    create().logPack(pack({ memberIds: ['x'] }));
    expect(rpc).not.toHaveBeenCalled();
  });

  it('a failed log never throws into the pack opening', async () => {
    rpc.and.rejectWith(new Error('offline'));
    expect(() => create().logPack(pack())).not.toThrow();
    await Promise.resolve();
  });

  it('a log that throws synchronously (client or token) does not throw either', () => {
    rpc.and.throwError('client blew up');
    expect(() => create().logPack(pack())).not.toThrow();
    TestBed.resetTestingModule();
    localStorage.removeItem(PLAYER_TOKEN_KEY);
    const randomUUID = spyOn(crypto, 'randomUUID').and.throwError('no randomUUID');
    rpc.calls.reset();
    expect(() => create().logPack(pack())).not.toThrow();
    expect(randomUUID).toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('getAdminStats passes the day range and throws the RPC error (non-admin is refused server-side)', async () => {
    rpc.and.resolveTo({ data: null, error: { message: 'get_gacha_admin_stats: admin only', code: '42501' } });
    const service = create();
    await expectAsync(service.getAdminStats(7)).toBeRejectedWith(jasmine.objectContaining({ code: '42501' }));
    expect(rpc).toHaveBeenCalledWith('get_gacha_admin_stats', { p_days: 7 });
  });
});
