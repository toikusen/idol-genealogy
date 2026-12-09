import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { provideRouter } from '@angular/router';
import { MyContributionsComponent } from './my-contributions.component';
import { SupabaseService } from '../../core/supabase.service';
import { ProposalService } from '../../core/proposal.service';
import { ProposalNoticeService } from '../../core/proposal-notice.service';
import { Proposal } from '../../models';

const mockSession = {
  user: {
    id: 'user-1',
    email: 'test@example.com',
    user_metadata: { display_name: 'TestUser' },
  },
} as any;

const mockProposals: Partial<Proposal>[] = [
  {
    id: 'p1', table_name: 'members', operation: 'INSERT',
    proposed_data: { name: '山田花子' }, original_data: {},
    record_id: 'r1', status: 'approved', created_at: '2026-01-15T00:00:00Z',
  } as unknown as Proposal,
  {
    id: 'p2', table_name: 'history', operation: 'UPDATE',
    proposed_data: {}, original_data: { name: 'AKB48' },
    record_id: 'r2', status: 'pending', created_at: '2026-02-01T00:00:00Z',
  } as unknown as Proposal,
];

describe('MyContributionsComponent', () => {
  let component: MyContributionsComponent;
  let fixture: ComponentFixture<MyContributionsComponent>;
  let supabaseSpy: jasmine.SpyObj<SupabaseService>;
  let proposalSpy: jasmine.SpyObj<ProposalService>;
  let noticeSpy: jasmine.SpyObj<ProposalNoticeService>;

  beforeEach(async () => {
    supabaseSpy = jasmine.createSpyObj('SupabaseService', ['getSessionOnce']);
    supabaseSpy.getSessionOnce.and.returnValue(Promise.resolve(mockSession));

    proposalSpy = jasmine.createSpyObj('ProposalService', ['getMyProposals']);
    proposalSpy.getMyProposals.and.returnValue(Promise.resolve(mockProposals as Proposal[]));

    noticeSpy = jasmine.createSpyObj('ProposalNoticeService', ['markSeen']);
    noticeSpy.markSeen.and.resolveTo(new Date('2026-03-01T00:00:00Z'));

    await TestBed.configureTestingModule({
      imports: [MyContributionsComponent],
      providers: [
        { provide: SupabaseService, useValue: supabaseSpy },
        { provide: ProposalService, useValue: proposalSpy },
        { provide: ProposalNoticeService, useValue: noticeSpy },
        provideRouter([]),
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MyContributionsComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => expect(component).toBeTruthy());

  it('should redirect to / when not logged in', async () => {
    supabaseSpy.getSessionOnce.and.returnValue(Promise.resolve(null));
    const router = TestBed.inject(Router);
    spyOn(router, 'navigate');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(router.navigate).toHaveBeenCalledWith(['/']);
  });

  it('should load proposals and set displayName on init', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.proposals.length).toBe(2);
    expect(component.displayName).toBe('TestUser');
    expect(component.loading).toBeFalse();
  });

  it('approvedCount returns count of approved proposals', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.approvedCount).toBe(1);
  });

  it('pendingCount returns count of pending proposals', async () => {
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.pendingCount).toBe(1);
  });

  it('getSubject returns proposed_data.name when present', () => {
    const p = { proposed_data: { name: '花子' }, original_data: {}, record_id: 'r' } as any;
    expect(component.getSubject(p)).toBe('花子');
  });

  it('getSubject falls back to original_data.name when proposed_data.name is absent', () => {
    const p = { proposed_data: {}, original_data: { name: 'AKB48' }, record_id: 'r' } as any;
    expect(component.getSubject(p)).toBe('AKB48');
  });

  it('getSubject falls back to record_id as last resort', () => {
    const p = { proposed_data: {}, original_data: {}, record_id: 'fallback-id' } as any;
    expect(component.getSubject(p)).toBe('fallback-id');
  });

  it('getOperationLabel maps INSERT, UPDATE, DELETE', () => {
    expect(component.getOperationLabel('INSERT')).toBe('新增');
    expect(component.getOperationLabel('UPDATE')).toBe('修改');
    expect(component.getOperationLabel('DELETE')).toBe('刪除');
  });

  it('formatDate converts ISO to YYYY.MM.DD', () => {
    expect(component.formatDate('2026-01-15T00:00:00Z')).toBe('2026.01.15');
  });

  describe('review results (IDOL-400)', () => {
    const reviewed: Proposal[] = [
      { id: 'r-new', table_name: 'groups', operation: 'INSERT', proposed_data: { name: '香港團' }, original_data: null,
        record_id: null, status: 'rejected', reviewer_note: '目前只收錄以台灣為主要活動地的團體與成員',
        submitter_id: 'user-1', reviewed_by: 'admin-1', reviewed_at: '2026-03-02T00:00:00Z', created_at: '2026-03-01T00:00:00Z' },
      { id: 'a-old', table_name: 'members', operation: 'UPDATE', proposed_data: { name: '舊的' }, original_data: {},
        record_id: 'm1', status: 'approved', reviewer_note: null,
        submitter_id: 'user-1', reviewed_by: 'admin-1', reviewed_at: '2026-02-01T00:00:00Z', created_at: '2026-01-01T00:00:00Z' },
      { id: 'self', table_name: 'members', operation: 'UPDATE', proposed_data: { name: '自己編' }, original_data: {},
        record_id: 'm2', status: 'approved', reviewer_note: null,
        submitter_id: 'user-1', reviewed_by: 'user-1', reviewed_at: '2026-03-05T00:00:00Z', created_at: '2026-03-05T00:00:00Z' },
      { id: 'wait', table_name: 'members', operation: 'UPDATE', proposed_data: { name: '等待' }, original_data: {},
        record_id: 'm3', status: 'pending', reviewer_note: null,
        submitter_id: 'user-1', reviewed_by: null, reviewed_at: null, created_at: '2026-03-06T00:00:00Z' },
    ] as unknown as Proposal[];

    async function render() {
      proposalSpy.getMyProposals.and.resolveTo(reviewed);
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    it('marks the bell seen when the page opens', async () => {
      await render();
      expect(noticeSpy.markSeen).toHaveBeenCalledTimes(1);
    });

    it('shows rejected proposals with the reason', async () => {
      const el = await render();
      expect(component.rejectedCount).toBe(1);
      expect(el.textContent).toContain('✕ 已退回');
      expect(el.querySelector('.mc-note')!.textContent).toBe('退回原因：目前只收錄以台灣為主要活動地的團體與成員');
    });

    it('tags only results reviewed since the last visit as NEW', async () => {
      const el = await render();
      expect(reviewed.filter(p => component.isNew(p)).map(p => p.id)).toEqual(['r-new']);
      expect(el.querySelectorAll('.mc-new').length).toBe(1);
      expect(el.textContent).toContain('新的審核結果 1 筆');
    });

    it('tags every review result NEW for a first-time visitor', async () => {
      noticeSpy.markSeen.and.resolveTo(null);
      await render();
      expect(component.newCount).toBe(2);
    });

    it('tags nothing when marking seen fails', async () => {
      noticeSpy.markSeen.and.rejectWith(new Error('offline'));
      const el = await render();
      expect(component.newCount).toBe(0);
      expect(el.textContent).toContain('✕ 已退回');
    });
  });
});
