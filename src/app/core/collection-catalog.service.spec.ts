import { TestBed } from '@angular/core/testing';
import { SupabaseService } from './supabase.service';
import { CollectionCatalogService, fetchAllPages } from './collection-catalog.service';

describe('CollectionCatalogService', () => {
  const setup = (rpc: jasmine.Spy, from: jasmine.Spy = jasmine.createSpy('from')) => {
    TestBed.configureTestingModule({
      providers: [CollectionCatalogService, { provide: SupabaseService, useValue: { client: { rpc, from } } }],
    });
    return TestBed.inject(CollectionCatalogService);
  };

  it('in RPC mode, a failed edge and a failed RPC fail the load instead of falling back to all-active', async () => {
    spyOn(window, 'fetch').and.resolveTo(new Response('nope', { status: 502 }));
    const rpc = jasmine.createSpy('rpc').and.resolveTo({ data: null, error: { message: 'boom' } });
    const from = jasmine.createSpy('from');
    const service = setup(rpc, from);
    service.live = true;

    await expectAsync(service.load()).toBeRejected();
    expect(rpc).toHaveBeenCalledOnceWith('get_collection_cards');
    expect(rpc).not.toHaveBeenCalledWith('get_sukigao_candidates');
    // Only the disbanded-group history read (IDOL-050) and the per-group colours (128), never the fallback's tables.
    expect(from.calls.allArgs()).toEqual([['history'], ['member_group_colors']]);
  });

  describe('per-group colours (migration 128)', () => {
    const M = '11111111-1111-4111-8111-111111111111';
    const G = '22222222-2222-4222-8222-222222222222';
    const card = {
      id: M, name: 'A', name_roman: null, photo_url: 'a.jpg', color: '#ff0000', color_name: '赤',
      group_ids: [G], group_names: ['G'], is_current: true, card_status: 'active', share_eligible: true,
    };
    /** A PostgREST builder stub: every chain call returns itself; range() answers `result(table)` on page one, then an empty page. */
    const fromStub = (result: (table: string) => { data: unknown; error: unknown }) => jasmine.createSpy('from').and.callFake((table: string) => {
      const q: Record<string, unknown> = {};
      for (const k of ['select', 'order', 'not', 'is', 'eq']) q[k] = () => q;
      q['range'] = async (from: number) => (from > 0 ? { data: [], error: null } : result(table));
      return q;
    });
    const load = async (result: (table: string) => { data: unknown; error: unknown }) => {
      spyOn(window, 'fetch').and.resolveTo(new Response(JSON.stringify([card]), { headers: { 'Content-Type': 'application/json' } }));
      const service = setup(jasmine.createSpy('rpc'), fromStub(result));
      service.live = true;
      return service.load();
    };

    it('loads the exceptions into the catalogue', async () => {
      const catalog = await load(t => t === 'member_group_colors'
        ? { data: [{ member_id: M, group_id: G, color: '#00FF00', color_name: '緑' }], error: null }
        : { data: [], error: null });
      expect(catalog.groupColors?.get(`${M}:${G}`)).toEqual({ color: '#00ff00', colorName: '緑' });
      // The card itself keeps members.color.
      expect(catalog.cards.get(M)?.color).toBe('#ff0000');
    });

    it('a missing table (128 not applied) still loads, with no exceptions', async () => {
      const catalog = await load(t => t === 'member_group_colors'
        ? { data: null, error: { code: '42P01', message: 'relation "member_group_colors" does not exist' } }
        : { data: [], error: null });
      expect(catalog.cards.get(M)?.color).toBe('#ff0000');
      expect(catalog.groupColors?.size).toBe(0);
    });
  });
});

describe('fetchAllPages', () => {
  const pager = (total: number, cap: number) => jasmine.createSpy('page').and.callFake(async (from: number, to: number) => {
    const end = Math.min(total, to + 1, from + cap);
    return { data: Array.from({ length: Math.max(0, end - from) }, (_, i) => from + i), error: null };
  });

  it('reads past the 1000-row cap', async () => {
    const page = pager(2345, 1000);
    const rows = await fetchAllPages<number>(page);
    expect(rows.length).toBe(2345);
    expect(new Set(rows).size).toBe(2345);
  });

  it('is not cut short when the server cap is smaller than the page size', async () => {
    const rows = await fetchAllPages<number>(pager(1234, 500), 1000);
    expect(rows.length).toBe(1234);
  });

  it('throws on a page error', async () => {
    const page = jasmine.createSpy('page').and.resolveTo({ data: null, error: new Error('x') });
    await expectAsync(fetchAllPages(page)).toBeRejected();
  });
});
