import { TestBed } from '@angular/core/testing';
import { AttachedHistoryError, ProposalService } from './proposal.service';
import { SupabaseService } from './supabase.service';
import { MemberService } from './member.service';

describe('ProposalService', () => {
  let service: ProposalService;
  let mockDb: any;
  let insertSpy: jasmine.Spy;
  let rpcSpy: jasmine.Spy;
  let proposalUpdateSpy: jasmine.Spy;

  beforeEach(() => {
    insertSpy = jasmine.createSpy('insert').and.returnValue(Promise.resolve({ error: null }));
    rpcSpy = jasmine.createSpy('rpc').and.returnValue(Promise.resolve({ error: null }));

    const createSelectChain = () => {
      const isChain = {
        gte: jasmine.createSpy('gte').and.returnValue(Promise.resolve({ count: 0, error: null }))
      };
      const eqChain = {
        is: jasmine.createSpy('is').and.returnValue(isChain),
        order: jasmine.createSpy('order').and.returnValue(Promise.resolve({ data: [], error: null }))
      };
      return { eq: jasmine.createSpy('eq').and.returnValue(eqChain) };
    };

    proposalUpdateSpy = jasmine.createSpy('update').and.returnValue({
      eq: jasmine.createSpy('eq').and.returnValue(Promise.resolve({ error: null }))
    });

    mockDb = {
      from: jasmine.createSpy('from').and.callFake((table: string) => {
        if (table === 'proposals') {
          return {
            insert: insertSpy,
            select: jasmine.createSpy('select').and.returnValue(createSelectChain()),
            update: proposalUpdateSpy,
          };
        }
        return {
          select: jasmine.createSpy('select').and.returnValue(createSelectChain()),
          insert: jasmine.createSpy('insert').and.returnValue({
            select: jasmine.createSpy('select').and.returnValue({
              single: jasmine.createSpy('single').and.returnValue(
                Promise.resolve({ data: { id: 'new-record-id' }, error: null })
              ),
            }),
          }),
          update: jasmine.createSpy('update').and.returnValue({
            eq: jasmine.createSpy('eq').and.returnValue(Promise.resolve({ error: null }))
          }),
          delete: jasmine.createSpy('delete').and.returnValue({
            eq: jasmine.createSpy('eq').and.returnValue(Promise.resolve({ error: null }))
          }),
        };
      }),
      rpc: rpcSpy,
    };

    TestBed.configureTestingModule({
      providers: [
        ProposalService,
        { provide: SupabaseService, useValue: { client: mockDb, getSessionOnce: () => Promise.resolve(null) } }
      ]
    });
    service = TestBed.inject(ProposalService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('submit() should call from(proposals).insert()', async () => {
    await service.submit({
      table_name: 'members',
      record_id: 'uuid-123',
      operation: 'UPDATE',
      proposed_data: { name: 'Test' },
      original_data: { name: 'Old' },
      submitter_name: 'Tester',
      submitter_id: null,
      submitter_email: null,
      submitter_note: null,
    });
    expect(mockDb.from).toHaveBeenCalledWith('proposals');
  });

  it('getPendingCount() should return 0 for empty result', async () => {
    const count = await service.getPendingCount();
    expect(count).toBe(0);
  });

  describe('submit() anonymous rate limit', () => {
    const anonymousProposal = {
      table_name: 'members' as const,
      record_id: 'uuid-123',
      operation: 'UPDATE' as const,
      proposed_data: { name: 'Test' },
      original_data: { name: 'Old' },
      submitter_name: 'Tester',
      submitter_id: null,
      submitter_email: null,
      submitter_note: null,
    };

    function mockRateLimitResult(result: { count?: number | null; error?: any }) {
      mockDb.from = jasmine.createSpy('from').and.callFake((table: string) => {
        if (table === 'proposals') {
          return {
            insert: insertSpy,
            select: jasmine.createSpy('select').and.returnValue({
              eq: jasmine.createSpy('eq').and.returnValue({
                is: jasmine.createSpy('is').and.returnValue({
                  gte: jasmine.createSpy('gte').and.returnValue(Promise.resolve(result)),
                }),
              }),
            }),
          };
        }
        return {};
      });
    }

    it('throws a rate-limit error when count >= 5', async () => {
      mockRateLimitResult({ count: 5, error: null });
      await expectAsync(service.submit(anonymousProposal)).toBeRejectedWithError('送出過於頻繁，請稍後再試');
      expect(insertSpy).not.toHaveBeenCalled();
    });

    it('fails closed and throws when the rate-limit query errors', async () => {
      mockRateLimitResult({ count: undefined, error: { message: 'db error' } });
      await expectAsync(service.submit(anonymousProposal)).toBeRejectedWithError('目前無法送出，請稍後再試');
      expect(insertSpy).not.toHaveBeenCalled();
    });

    it('calls insert when count < 5', async () => {
      mockRateLimitResult({ count: 2, error: null });
      await service.submit(anonymousProposal);
      expect(insertSpy).toHaveBeenCalledWith(anonymousProposal);
    });
  });

  describe('approve', () => {
    function spyTables(historyError: any = null) {
      const inserts: Record<string, any[]> = {};
      mockDb.from = jasmine.createSpy('from').and.callFake((table: string) => {
        if (table === 'proposals') {
          return { update: proposalUpdateSpy };
        }
        return {
          insert: jasmine.createSpy('insert').and.callFake((payload: any) => {
            (inserts[table] ??= []).push(payload);
            if (table === 'history') return Promise.resolve({ error: historyError });
            return {
              select: () => ({ single: () => Promise.resolve({ data: { id: 'new-member-id' }, error: null }) }),
            };
          }),
        };
      });
      return inserts;
    }

    it('inserts the attached history with the new member id', async () => {
      const inserts = spyTables();
      await service.approve({
        id: 'p1', table_name: 'members', record_id: null, operation: 'INSERT',
        proposed_data: { name: '和希', _history: { group_id: 'g1', status: 'active', joined_at: '2024-01-01' } },
      } as any);
      expect(inserts['members']).toEqual([{ name: '和希' }]);
      expect(inserts['history']).toEqual([
        { group_id: 'g1', status: 'active', joined_at: '2024-01-01', member_id: 'new-member-id' },
      ]);
    });

    it('creates only the member when nothing is attached', async () => {
      const inserts = spyTables();
      await service.approve({
        id: 'p1', table_name: 'members', record_id: null, operation: 'INSERT',
        proposed_data: { name: '和希' },
      } as any);
      expect(inserts['members']).toEqual([{ name: '和希' }]);
      expect(inserts['history']).toBeUndefined();
    });

    it('keeps the member and still approves when the history insert fails', async () => {
      const inserts = spyTables({ message: 'invalid status' });
      await expectAsync(service.approve({
        id: 'p1', table_name: 'members', record_id: null, operation: 'INSERT',
        proposed_data: { name: '和希', _history: { group_id: 'g1', status: 'x', joined_at: '2024-01-01' } },
      } as any)).toBeRejectedWithError(AttachedHistoryError, '成員已建立，但附帶經歷建立失敗：invalid status，請到成員頁手動補上');
      expect(inserts['members']).toEqual([{ name: '和希' }]);
      expect(proposalUpdateSpy).toHaveBeenCalledWith(
        jasmine.objectContaining({ status: 'approved', record_id: 'new-member-id' })
      );
    });

    it('leaves _history alone on a non-members INSERT', async () => {
      const inserts = spyTables();
      await service.approve({
        id: 'p1', table_name: 'companies', record_id: null, operation: 'INSERT',
        proposed_data: { name: '新公司', _history: { group_id: 'g1' } },
      } as any);
      expect(inserts['companies']).toEqual([{ name: '新公司', _history: { group_id: 'g1' } }]);
      expect(inserts['history']).toBeUndefined();
    });

    it('invalidates the member cache after applying a members proposal', async () => {
      const memberService = TestBed.inject(MemberService);
      const spy = spyOn(memberService, 'invalidateCache');
      await service.approve({
        id: 'p1',
        table_name: 'members',
        record_id: null,
        operation: 'INSERT',
        proposed_data: { name: '和希' },
      } as any);
      expect(spy).toHaveBeenCalled();
    });

    it('stores the new row id as record_id when approving an INSERT', async () => {
      await service.approve({
        id: 'p1',
        table_name: 'companies',
        record_id: null,
        operation: 'INSERT',
        proposed_data: { name: '新公司' },
      } as any);
      expect(proposalUpdateSpy).toHaveBeenCalledWith(
        jasmine.objectContaining({ record_id: 'new-record-id' })
      );
    });

    it('does not touch the target table when approving a report (empty UPDATE)', async () => {
      await service.approve({
        id: 'p3',
        table_name: 'group_songs',
        record_id: 'song-1',
        operation: 'UPDATE',
        proposed_data: {},
        submitter_note: '這首歌的作曲者寫錯了',
      } as any);
      expect(mockDb.from).not.toHaveBeenCalledWith('group_songs');
      expect(proposalUpdateSpy).toHaveBeenCalledWith(
        jasmine.objectContaining({ status: 'approved', record_id: 'song-1' })
      );
    });

    it('keeps the existing record_id when approving an UPDATE', async () => {
      await service.approve({
        id: 'p2',
        table_name: 'companies',
        record_id: 'existing-id',
        operation: 'UPDATE',
        proposed_data: { name: '改名' },
      } as any);
      expect(proposalUpdateSpy).toHaveBeenCalledWith(
        jasmine.objectContaining({ record_id: 'existing-id' })
      );
    });
  });

  describe('getApprovedByRecord', () => {
    it('should call rpc with correct params and return proposals', async () => {
      mockDb.rpc = jasmine.createSpy('rpc').and.returnValue(
        Promise.resolve({ data: [{ id: 'p1', table_name: 'members' }], error: null })
      );
      const result = await service.getApprovedByRecord('members', 'uuid-abc');
      expect(mockDb.rpc).toHaveBeenCalledWith('get_approved_by_record', {
        p_table_name: 'members',
        p_record_id: 'uuid-abc',
      });
      expect(result.length).toBe(1);
      expect(result[0].id).toBe('p1');
    });

    it('should throw if rpc returns error', async () => {
      mockDb.rpc = jasmine.createSpy('rpc').and.returnValue(
        Promise.resolve({ data: null, error: { message: 'rpc error' } })
      );
      await expectAsync(service.getApprovedByRecord('members', 'x')).toBeRejected();
    });
  });

  describe('getMyProposals', () => {
    it('includes rejected proposals so the contributor can read why (IDOL-400)', async () => {
      const order = jasmine.createSpy('order').and.resolveTo({ data: [{ id: 'p1' }], error: null });
      const inSpy = jasmine.createSpy('in').and.returnValue({ order });
      const eq = jasmine.createSpy('eq').and.returnValue({ in: inSpy });
      mockDb.from = jasmine.createSpy('from').and.returnValue({ select: () => ({ eq }) });

      const result = await service.getMyProposals('user-1');

      expect(eq).toHaveBeenCalledWith('submitter_id', 'user-1');
      expect(inSpy).toHaveBeenCalledWith('status', ['pending', 'approved', 'rejected']);
      expect(result.length).toBe(1);
    });
  });

  describe('getLeaderboard', () => {
    it('should call get_leaderboard rpc and return entries', async () => {
      mockDb.rpc = jasmine.createSpy('rpc').and.returnValue(
        Promise.resolve({
          data: [{ submitter_id: 'u1', submitter_name: 'Alice', total: 5, by_table: { members: 5 } }],
          error: null,
        })
      );
      const result = await service.getLeaderboard();
      expect(mockDb.rpc).toHaveBeenCalledWith('get_leaderboard');
      expect(result.length).toBe(1);
      expect(result[0].total).toBe(5);
    });
  });

  describe('getApprovedSongsByField', () => {
    it('should call rpc with correct params and return proposals', async () => {
      mockDb.rpc = jasmine.createSpy('rpc').and.returnValue(
        Promise.resolve({ data: [{ id: 'song-p1', table_name: 'member_songs' }], error: null })
      );
      const result = await service.getApprovedSongsByField('member_songs', 'member_id', 'member-abc');
      expect(mockDb.rpc).toHaveBeenCalledWith('get_approved_songs_by_field', {
        p_table_name: 'member_songs',
        p_field: 'member_id',
        p_value: 'member-abc',
      });
      expect(result.length).toBe(1);
      expect(result[0].id).toBe('song-p1');
    });
  });

  describe('recordDirectEdit', () => {
    it('should record an approved UPDATE proposal for changed fields', async () => {
      await service.recordDirectEdit(
        'members', 'rec-1',
        { name: 'Old', photo_status: null },
        { name: 'New', photo_status: 'allowed' },
      );
      expect(rpcSpy).toHaveBeenCalled();
      const [fn, params] = rpcSpy.calls.mostRecent().args;
      expect(fn).toBe('insert_approved_proposal');
      expect(params.p_table_name).toBe('members');
      expect(params.p_record_id).toBe('rec-1');
      expect(params.p_operation).toBe('UPDATE');
      expect(params.p_proposed_data['name']).toBe('New');
      expect(params.p_proposed_data['photo_status']).toBe('allowed');
      expect(params.p_original_data['name']).toBe('Old');
    });

    it('should not record when no allowed fields changed', async () => {
      await service.recordDirectEdit(
        'members', 'rec-1',
        { name: 'Same' },
        { name: 'Same' },
      );
      expect(rpcSpy).not.toHaveBeenCalled();
    });

    it('should include member_id and group_id anchors in history UPDATE even when unchanged', async () => {
      await service.recordDirectEdit(
        'history', 'hist-1',
        { member_id: 'm-uuid', group_id: 'g-uuid', status: 'active' },
        { member_id: 'm-uuid', group_id: 'g-uuid', status: 'graduated' },
      );
      expect(rpcSpy).toHaveBeenCalled();
      const params = rpcSpy.calls.mostRecent().args[1];
      expect(params.p_proposed_data['member_id']).toBe('m-uuid');
      expect(params.p_proposed_data['group_id']).toBe('g-uuid');
      expect(params.p_original_data['member_id']).toBe('m-uuid');
      expect(params.p_original_data['group_id']).toBe('g-uuid');
      expect(params.p_proposed_data['status']).toBe('graduated');
    });

    it('should record an INSERT proposal with non-null allowed fields', async () => {
      await service.recordDirectEdit(
        'members', 'new-rec',
        {},
        { name: 'NewMember', photo_status: 'allowed', color: null },
        'INSERT',
      );
      expect(rpcSpy).toHaveBeenCalled();
      const params = rpcSpy.calls.mostRecent().args[1];
      expect(params.p_operation).toBe('INSERT');
      expect(params.p_proposed_data['name']).toBe('NewMember');
      expect(params.p_proposed_data['photo_status']).toBe('allowed');
      expect(params.p_proposed_data['color']).toBeUndefined();
    });

    it('should include owner anchor fields for song INSERT proposals', async () => {
      await service.recordDirectEdit(
        'member_songs', 'song-1',
        {},
        { member_id: 'member-1', title: 'Song title' },
        'INSERT',
      );
      expect(rpcSpy).toHaveBeenCalled();
      const params = rpcSpy.calls.mostRecent().args[1];
      expect(params.p_proposed_data['member_id']).toBe('member-1');
      expect(params.p_proposed_data['title']).toBe('Song title');
    });

    it('should record a DELETE proposal with original song data and owner anchor', async () => {
      await service.recordDirectEdit(
        'group_songs', 'song-2',
        { group_id: 'group-1', title: 'Old song' },
        {},
        'DELETE',
      );
      expect(rpcSpy).toHaveBeenCalled();
      const params = rpcSpy.calls.mostRecent().args[1];
      expect(params.p_operation).toBe('DELETE');
      expect(params.p_original_data['group_id']).toBe('group-1');
      expect(params.p_original_data['title']).toBe('Old song');
      expect(params.p_proposed_data['group_id']).toBe('group-1');
    });

    it('should not record an INSERT proposal when no allowed fields are non-null', async () => {
      await service.recordDirectEdit(
        'members', 'new-rec',
        {},
        { color: null, notes: null },
        'INSERT',
      );
      expect(rpcSpy).not.toHaveBeenCalled();
    });
  });
});
