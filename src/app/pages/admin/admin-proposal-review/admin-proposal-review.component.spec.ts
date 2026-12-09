import { AttachedHistoryError } from '../../../core/proposal.service';
import { AdminProposalReviewComponent, REJECT_REASONS } from './admin-proposal-review.component';

/** The attached-history getters read only proposal and editedData; no injected service is touched. */
function review(editedData: Record<string, any>): AdminProposalReviewComponent {
  const none = null as any;
  const c = new AdminProposalReviewComponent(none, none, none, none, none);
  c.proposal = { proposed_data: structuredClone(editedData) } as any;
  c.editedData = editedData;
  return c;
}

describe('AdminProposalReviewComponent attached history', () => {
  it('lists the attached history fields in history field order', () => {
    const c = review({ name: '和希', _history: { joined_at: '2024-01-01', status: 'active', group_id: 'g1' } });
    expect(c.attachedHistoryEntries.map(e => e.key)).toEqual(['group_id', 'status', 'joined_at']);
  });

  it('lists nothing when no history is attached', () => {
    expect(review({ name: '和希' }).attachedHistoryEntries).toEqual([]);
  });

  it('drops the attached history so approval creates only the member', () => {
    const c = review({ name: '和希', _history: { group_id: 'g1' } });
    c.removeAttachedHistory();
    expect(c.editedData).toEqual({ name: '和希' });
  });
});

describe('AdminProposalReviewComponent approving an attached history', () => {
  const memberProposal = () => ({
    id: 'p1', table_name: 'members', operation: 'INSERT', status: 'pending', record_id: null,
    proposed_data: { name: '和希', _history: { group_id: 'g1', status: 'active', joined_at: '2024-01-01' } },
  } as any);

  function withApprove(approve: jasmine.Spy) {
    const none = null as any;
    const router = { navigate: jasmine.createSpy('navigate') };
    const c = new AdminProposalReviewComponent(none, router as any, { approve } as any, none, none);
    const proposal = memberProposal();
    c.proposal = proposal;
    c.editedData = structuredClone(proposal.proposed_data);
    return c;
  }

  it('keeps a cleared row editable instead of dropping it', () => {
    const c = withApprove(jasmine.createSpy());
    c.editedData['_history'].joined_at = '';
    expect(c.attachedHistoryEntries.map(e => e.key)).toContain('joined_at');
  });

  it('drops blank attached fields before approving', async () => {
    const approve = jasmine.createSpy().and.returnValue(Promise.resolve());
    const c = withApprove(approve);
    c.editedData['_history'].status = '  ';
    await c.approve();
    expect(approve.calls.mostRecent().args[1]._history).toEqual({ group_id: 'g1', joined_at: '2024-01-01' });
  });

  it('treats an attached history with every field cleared as removed', async () => {
    const approve = jasmine.createSpy().and.returnValue(Promise.resolve());
    const c = withApprove(approve);
    c.editedData['_history'] = { group_id: '', status: ' ', joined_at: '' };
    await c.approve();
    expect(approve.calls.mostRecent().args[1]).toEqual({ name: '和希' });
  });

  it('marks the proposal approved when only the attached history failed, so it cannot be approved twice', async () => {
    const approve = jasmine.createSpy().and.returnValue(Promise.reject(new AttachedHistoryError('boom')));
    const c = withApprove(approve);
    await c.approve();
    expect(c.proposal!.status).toBe('approved');
    expect(c.error).toContain('成員已建立');
  });
});

describe('AdminProposalReviewComponent approving a cleared history field', () => {
  it('passes left_at: null through to approve unchanged', async () => {
    const approve = jasmine.createSpy().and.returnValue(Promise.resolve());
    const none = null as any;
    const router = { navigate: jasmine.createSpy('navigate') };
    const c = new AdminProposalReviewComponent(none, router as any, { approve } as any, none, none);
    const proposal = {
      id: 'p1', table_name: 'history', operation: 'UPDATE', status: 'pending', record_id: 'h1',
      original_data: { status: 'graduated', left_at: '2025-03-31' },
      proposed_data: { member_id: 'm1', group_id: 'g1', status: 'active', joined_at: '2024-01-01', left_at: null },
    } as any;
    c.proposal = proposal;
    c.editedData = structuredClone(proposal.proposed_data);
    await c.approve();
    expect(c.error).toBe('');
    const [approved, reviewed] = approve.calls.mostRecent().args;
    // No admin edits: approve() applies proposed_data as-is, which carries the null.
    expect(reviewed).toBeUndefined();
    expect(approved.proposed_data.left_at).toBeNull();
  });

  it('keeps left_at: null when the admin also edits another field', async () => {
    const approve = jasmine.createSpy().and.returnValue(Promise.resolve());
    const none = null as any;
    const c = new AdminProposalReviewComponent(none, { navigate: () => {} } as any, { approve } as any, none, none);
    const proposal = {
      id: 'p1', table_name: 'history', operation: 'UPDATE', status: 'pending', record_id: 'h1',
      proposed_data: { member_id: 'm1', status: 'active', joined_at: '2024-01-01', left_at: null },
    } as any;
    c.proposal = proposal;
    c.editedData = { ...structuredClone(proposal.proposed_data), joined_at: '2024-02-01' };
    await c.approve();
    const reviewed = approve.calls.mostRecent().args[1];
    expect(reviewed).toEqual(jasmine.objectContaining({ joined_at: '2024-02-01', left_at: null }));
    expect('left_at' in reviewed).toBeTrue();
  });
});

describe('AdminProposalReviewComponent review notes (IDOL-400)', () => {
  function withService(service: Record<string, jasmine.Spy>) {
    const none = null as any;
    const router = { navigate: jasmine.createSpy('navigate') };
    const c = new AdminProposalReviewComponent(none, router as any, service as any, none, none);
    c.proposal = {
      id: 'p9', table_name: 'groups', operation: 'INSERT', status: 'pending', record_id: null,
      proposed_data: { name: '香港團' },
    } as any;
    c.editedData = { name: '香港團' };
    return c;
  }

  it('offers the Taiwan-only reason as a one-tap reject reason', () => {
    expect(REJECT_REASONS).toContain('目前只收錄以台灣為主要活動地的團體與成員');
  });

  it('sends the trimmed reject reason', async () => {
    const reject = jasmine.createSpy('reject').and.resolveTo();
    const c = withService({ reject });
    c.rejectNote = `  ${REJECT_REASONS[0]} `;
    await c.reject();
    expect(reject).toHaveBeenCalledWith('p9', REJECT_REASONS[0]);
  });

  it('sends no reason when the box is blank', async () => {
    const reject = jasmine.createSpy('reject').and.resolveTo();
    const c = withService({ reject });
    c.rejectNote = '   ';
    await c.reject();
    expect(reject).toHaveBeenCalledWith('p9', undefined);
  });

  it('passes the optional approval note through', async () => {
    const approve = jasmine.createSpy('approve').and.resolveTo();
    const c = withService({ approve });
    c.approveNote = ' 謝謝補充 ';
    await c.approve();
    expect(approve.calls.mostRecent().args[2]).toBe('謝謝補充');
  });

  it('approves without a note by default', async () => {
    const approve = jasmine.createSpy('approve').and.resolveTo();
    const c = withService({ approve });
    await c.approve();
    expect(approve.calls.mostRecent().args[2]).toBeUndefined();
  });
});
