import { TestBed } from '@angular/core/testing';
import { ProposalNoticeService } from './proposal-notice.service';
import { SupabaseService } from './supabase.service';

describe('ProposalNoticeService', () => {
  let service: ProposalNoticeService;
  let rpc: jasmine.Spy;

  beforeEach(() => {
    rpc = jasmine.createSpy('rpc');
    TestBed.configureTestingModule({
      providers: [{ provide: SupabaseService, useValue: { client: { rpc } } }],
    });
    service = TestBed.inject(ProposalNoticeService);
  });

  it('refresh() stores the unread count', async () => {
    rpc.and.resolveTo({ data: 3, error: null });
    await service.refresh();
    expect(rpc).toHaveBeenCalledWith('get_proposal_notice_count');
    expect(service.count()).toBe(3);
  });

  it('refresh() keeps the last count when the call fails', async () => {
    service.count.set(2);
    rpc.and.resolveTo({ data: null, error: { message: 'boom' } });
    await service.refresh();
    expect(service.count()).toBe(2);
  });

  it('markSeen() zeroes the count and returns the previous seen time', async () => {
    service.count.set(4);
    rpc.and.resolveTo({ data: '2026-12-01T00:00:00+00:00', error: null });
    const prev = await service.markSeen();
    expect(rpc).toHaveBeenCalledWith('mark_proposal_notices_seen');
    expect(service.count()).toBe(0);
    expect(prev?.toISOString()).toBe('2026-12-01T00:00:00.000Z');
  });

  it('markSeen() returns null for a user who has never looked', async () => {
    rpc.and.resolveTo({ data: null, error: null });
    expect(await service.markSeen()).toBeNull();
  });

  it('markSeen() throws and keeps the count when the call fails', async () => {
    service.count.set(1);
    rpc.and.resolveTo({ data: null, error: { message: 'boom' } });
    await expectAsync(service.markSeen()).toBeRejected();
    expect(service.count()).toBe(1);
  });

  it('a count requested before markSeen() cannot bring the bell back', async () => {
    let answerCount!: (v: unknown) => void;
    rpc.and.callFake((name: string) => name === 'get_proposal_notice_count'
      ? new Promise(resolve => (answerCount = resolve))
      : Promise.resolve({ data: null, error: null }));
    const pending = service.refresh();
    await service.markSeen();
    answerCount({ data: 2, error: null });
    await pending;
    expect(service.count()).toBe(0);
  });

  it('a count requested before sign-out is dropped', async () => {
    let answerCount!: (v: unknown) => void;
    rpc.and.callFake(() => new Promise(resolve => (answerCount = resolve)));
    const pending = service.refresh();
    service.reset();
    answerCount({ data: 5, error: null });
    await pending;
    expect(service.count()).toBe(0);
  });

  it('a count requested while markSeen() is in flight is read after the mark lands', async () => {
    // A server whose count drops to 0 once the mark has been written.
    let marked = false;
    let answerMark!: () => void;
    rpc.and.callFake((name: string) => name === 'mark_proposal_notices_seen'
      ? new Promise(resolve => (answerMark = () => { marked = true; resolve({ data: null, error: null }); }))
      : Promise.resolve({ data: marked ? 0 : 2, error: null }));
    service.count.set(2);

    const mark = service.markSeen();
    const refresh = service.refresh();
    await Promise.resolve();
    expect(rpc).not.toHaveBeenCalledWith('get_proposal_notice_count');

    answerMark();
    await Promise.all([mark, refresh]);
    expect(rpc).toHaveBeenCalledWith('get_proposal_notice_count');
    expect(service.count()).toBe(0);
  });

  it('a failed mark does not block later count reads', async () => {
    rpc.and.callFake((name: string) => Promise.resolve(name === 'mark_proposal_notices_seen'
      ? { data: null, error: { message: 'boom' } }
      : { data: 3, error: null }));
    const mark = service.markSeen();
    const refresh = service.refresh();
    await expectAsync(mark).toBeRejected();
    await refresh;
    expect(service.count()).toBe(3);
  });
});
