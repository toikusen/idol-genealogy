import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ProposalPanelComponent } from './proposal-panel.component';
import { SupabaseService } from '../../core/supabase.service';
import { ProposalService } from '../../core/proposal.service';
import { CompanyService } from '../../core/company.service';
import { AnalyticsService } from '../../core/analytics.service';

const PARTIAL = '請選到日（不確定請選 1 日並在備註說明）';

/** Neither `allowedFields` nor `isLocked` touches an injected service. */
function panel(): ProposalPanelComponent {
  const none = null as any;
  return new ProposalPanelComponent(none, none, none, none, none, none);
}

describe('ProposalPanelComponent locked fields', () => {
  it('locks nothing by default', () => {
    const p = panel();
    p.tableName = 'groups';
    expect(p.isLocked('company_id')).toBe(false);
  });

  it('reports a locked field so the template renders it read-only', () => {
    const p = panel();
    p.tableName = 'groups';
    p.lockedFields = ['company_id'];
    expect(p.isLocked('company_id')).toBe(true);
    expect(p.isLocked('founded_at')).toBe(false);
  });

  it('keeps a locked field in allowedFields so its value is submitted unchanged', () => {
    const p = panel();
    p.tableName = 'groups';
    p.lockedFields = ['company_id'];
    // Dropping it from allowedFields would leave it out of proposed_data; the
    // point is for it to round-trip untouched, not to disappear.
    expect(p.allowedFields).toContain('company_id');
    expect(p.allowedFields).toContain('founded_at');
    expect(p.allowedFields).toContain('disbanded_at');
  });
});

describe('ProposalPanelComponent history group requirement', () => {
  it('requires group_id for a Taiwan-group history', () => {
    const p = panel();
    p.tableName = 'history';
    p.requiredFields = ['group_id', 'status', 'joined_at'];
    expect(p.effectiveRequiredFields).toEqual(['group_id', 'status', 'joined_at']);
  });

  it('swaps group_id for external_group_name on an overseas/solo history', () => {
    const p = panel();
    p.tableName = 'history';
    p.requiredFields = ['group_id', 'status', 'joined_at'];
    p.isExternalRecord = true;
    expect(p.effectiveRequiredFields).toEqual(['external_group_name', 'status', 'joined_at']);
    expect(p.fieldLabel('external_group_name').endsWith(' *')).toBe(true);
  });
});

describe('ProposalPanelComponent attached history', () => {
  function memberInsert() {
    const p = panel();
    p.tableName = 'members';
    p.operation = 'INSERT';
    return p;
  }

  it('attaches nothing when the section is empty or only whitespace', () => {
    const p = memberInsert();
    p.attachHistory.external_group_name = '   ';
    expect(p.attachedHistoryPayload()).toEqual({ history: null, missing: [] });
  });

  it('reports missing required fields once the section is started', () => {
    const p = memberInsert();
    p.attachHistory.group_id = 'g1';
    expect(p.attachedHistoryPayload().missing).toEqual(['status', 'joined_at']);
  });

  it('builds a Taiwan-group entry and ignores the overseas fields', () => {
    const p = memberInsert();
    Object.assign(p.attachHistory, { group_id: 'g1', status: 'active', external_group_name: 'AKB48' });
    p.joinedYear = 2024; p.joinedMonth = 3; p.joinedDay = 5;
    expect(p.attachedHistoryPayload()).toEqual({
      history: { group_id: 'g1', status: 'active', joined_at: '2024-03-05' },
      missing: [],
    });
  });

  it('requires external_group_name instead of group_id for overseas/solo', () => {
    const p = memberInsert();
    p.isExternalRecord = true;
    Object.assign(p.attachHistory, { group_id: 'g1', status: 'active' });
    p.joinedYear = 2024; p.joinedMonth = 3; p.joinedDay = 5;
    expect(p.attachedHistoryPayload()).toEqual({
      history: { status: 'active', joined_at: '2024-03-05' },
      missing: ['external_group_name'],
    });
  });
});

describe('ProposalPanelComponent clearing a history field on UPDATE', () => {
  const original = {
    id: 'h1', member_id: 'm1', group_id: 'g1', status: 'graduated',
    joined_at: '2024-01-01', left_at: '2025-03-31', name_at_time: null, role: null, notes: null,
  };

  async function editPanel() {
    const submit = jasmine.createSpy('submit').and.returnValue(Promise.resolve());
    const supabase = { getSessionOnce: () => Promise.resolve(null) };
    const analytics = { trackEvent: () => {} };
    const el = { nativeElement: { querySelector: () => null } };
    const p = new ProposalPanelComponent(supabase as any, { submit } as any, null as any, null as any, el as any, analytics as any);
    p.tableName = 'history';
    p.operation = 'UPDATE';
    p.recordId = 'h1';
    p.originalData = original;
    p.requiredFields = ['member_id', 'group_id', 'status', 'joined_at'];
    await p.ngOnInit();
    p.loggedInName = 'tester';
    return { p, submit };
  }

  it('sends left_at: null when only left_at is cleared, and counts it as a change', async () => {
    const { p, submit } = await editPanel();
    p.leftYear = 0; p.leftMonth = 0; p.leftDay = 0;
    await p.submitProposal();
    expect(p.error).toBe('');
    expect(submit).toHaveBeenCalled();
    const proposed = submit.calls.mostRecent().args[0].proposed_data;
    expect(proposed).toEqual(jasmine.objectContaining({ left_at: null, status: 'graduated', joined_at: '2024-01-01' }));
    // Fields that were already empty stay out of the payload.
    expect('name_at_time' in proposed).toBeFalse();
  });

  it('sends status and the cleared left_at together when reactivating', async () => {
    const { p, submit } = await editPanel();
    p.formData['status'] = 'active';
    p.leftYear = 0; p.leftMonth = 0; p.leftDay = 0;
    await p.submitProposal();
    expect(submit.calls.mostRecent().args[0].proposed_data).toEqual(jasmine.objectContaining({ status: 'active', left_at: null }));
  });

  it('blocks a partial left_at (year only) with a field error instead of dropping it', async () => {
    const { p, submit } = await editPanel();
    p.leftYear = 2025; p.leftMonth = 0; p.leftDay = 0;
    await p.submitProposal();
    expect(submit).not.toHaveBeenCalled();
    expect(p.fieldErrors['left_at']).toBe(PARTIAL);
  });

  it('blocks a year+month joined_at with a field error, not "required"', async () => {
    const { p, submit } = await editPanel();
    p.joinedYear = 2024; p.joinedMonth = 3; p.joinedDay = 0;
    await p.submitProposal();
    expect(submit).not.toHaveBeenCalled();
    expect(p.fieldErrors['joined_at']).toBe(PARTIAL);
  });

  it('treats select string values ("0") as empty', async () => {
    const { p, submit } = await editPanel();
    (p as any).leftYear = '0'; (p as any).leftMonth = '0'; (p as any).leftDay = '0';
    await p.submitProposal();
    expect(submit.calls.mostRecent().args[0].proposed_data).toEqual(jasmine.objectContaining({ left_at: null }));
  });

  it('submits a full date change', async () => {
    const { p, submit } = await editPanel();
    p.leftYear = 2025; p.leftMonth = 4; p.leftDay = 1;
    await p.submitProposal();
    expect(p.fieldErrors).toEqual({});
    expect(submit.calls.mostRecent().args[0].proposed_data).toEqual(jasmine.objectContaining({ left_at: '2025-04-01' }));
  });

  it('still omits empty fields on INSERT', async () => {
    const { p, submit } = await editPanel();
    p.operation = 'INSERT';
    p.leftYear = 0; p.leftMonth = 0; p.leftDay = 0;
    p.formData['notes'] = '';
    await p.submitProposal();
    const proposed = submit.calls.mostRecent().args[0].proposed_data;
    expect('left_at' in proposed).toBeFalse();
    expect('notes' in proposed).toBeFalse();
  });
});

describe('ProposalPanelComponent date selectors', () => {
  it('clears month and day when the year is reset to empty', () => {
    const p = panel();
    p.leftYear = 2025; p.leftMonth = 3; p.leftDay = 31;
    p.setYear('left', '0');
    expect([p.leftYear, p.leftMonth, p.leftDay]).toEqual([0, 0, 0]);
  });

  it('keeps month and day when a different year is picked', () => {
    const p = panel();
    p.joinedYear = 2024; p.joinedMonth = 3; p.joinedDay = 5;
    p.setYear('joined', '2023');
    expect([p.joinedYear, p.joinedMonth, p.joinedDay]).toEqual([2023, 3, 5]);
  });

  it('flags partial founded_at / disbanded_at on groups and ignores empty or full ones', () => {
    const p = panel();
    p.tableName = 'groups';
    p.foundedYear = 2020; p.foundedMonth = 1; p.foundedDay = 1;
    expect(p.partialDateFields()).toEqual([]);
    p.disbandedYear = 2024;
    expect(p.partialDateFields()).toEqual(['disbanded_at']);
  });

  it('flags a partial attached-history date on a new member', () => {
    const p = panel();
    p.tableName = 'members';
    p.joinedYear = 2024; p.joinedMonth = 3;
    expect(p.partialDateFields()).toEqual(['attach.joined_at']);
  });
});

describe('ProposalPanelComponent daysForMonth', () => {
  it('coerces string months from the select', () => {
    const p = panel();
    expect(p.daysForMonth('2', '2020').length).toBe(29);
    expect(p.daysForMonth('2', '2021').length).toBe(28);
    expect(p.daysForMonth('4', '2021').length).toBe(30);
    expect(p.daysForMonth('2').length).toBe(29);
  });

  it('flags a day past the end of a newly chosen month', () => {
    const p = panel();
    p.tableName = 'history';
    (p as any).leftYear = '2021'; (p as any).leftMonth = '4'; (p as any).leftDay = '31';
    expect(p.partialDateFields()).toEqual(['left_at']);
    (p as any).joinedYear = '2021'; (p as any).joinedMonth = '2'; (p as any).joinedDay = '29';
    expect(p.partialDateFields()).toEqual(['joined_at', 'left_at']);
    (p as any).joinedYear = '2020';
    expect(p.partialDateFields()).toEqual(['left_at']);
  });
});

describe('ProposalPanelComponent history member field', () => {
  const original = {
    id: 'h1', member_id: 'm1', group_id: 'g1', status: 'active',
    joined_at: '2024-01-01', left_at: null, name_at_time: null, role: null, notes: null,
  };

  async function render(operation: 'UPDATE' | 'INSERT', originalData: Record<string, any>) {
    const submit = jasmine.createSpy('submit').and.returnValue(Promise.resolve());
    await TestBed.configureTestingModule({
      imports: [ProposalPanelComponent],
      providers: [
        { provide: SupabaseService, useValue: { getSessionOnce: () => Promise.resolve(null) } },
        { provide: ProposalService, useValue: { submit } },
        { provide: CompanyService, useValue: { getAll: () => Promise.resolve([]) } },
        { provide: AnalyticsService, useValue: { trackEvent: () => {} } },
        provideRouter([]),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ProposalPanelComponent);
    const p = fixture.componentInstance;
    p.tableName = 'history';
    p.operation = operation;
    p.recordId = operation === 'UPDATE' ? 'h1' : null as any;
    p.originalData = originalData ?? {};
    p.groupMembers = [{ id: 'm1', name: 'あいみ' }, { id: 'm2', name: 'ゆい' }];
    p.requiredFields = ['member_id', 'group_id', 'status', 'joined_at'];
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    p.loggedInName = 'tester';
    return { fixture, p, submit, host: fixture.nativeElement as HTMLElement };
  }

  it('UPDATE from member page: shows the member read-only with no search or dropdown', async () => {
    const { host } = await render('UPDATE', original);
    expect(host.querySelector('input[name="memberSearch"]')).toBeNull();
    expect(host.querySelector('select[name="member_id"]')).toBeNull();
    const locked = [...host.querySelectorAll<HTMLInputElement>('input[disabled]')].map(i => i.value);
    expect(locked).toContain('あいみ');
  });

  it('UPDATE keeps member_id from originalData even if formData was changed', async () => {
    const { p, submit } = await render('UPDATE', original);
    p.formData['member_id'] = 'm2';
    p.formData['role'] = 'リーダー';
    await p.submitProposal();
    expect(p.error).toBe('');
    expect(submit).toHaveBeenCalled();
    expect(submit.calls.mostRecent().args[0].proposed_data.member_id).toBe('m1');
  });

  it('INSERT without a pre-filled member still offers search + dropdown', async () => {
    const { host } = await render('INSERT', { group_id: 'g1' });
    expect(host.querySelector('input[name="memberSearch"]')).not.toBeNull();
    expect(host.querySelector('select[name="member_id"]')).not.toBeNull();
  });

  it('UPDATE does not send notes, even when the row already has one', async () => {
    const { p, submit } = await render('UPDATE', { ...original, notes: '既有備注' });
    p.formData['role'] = 'リーダー';
    await p.submitProposal();
    expect(p.error).toBe('');
    expect('notes' in submit.calls.mostRecent().args[0].proposed_data).toBeFalse();
  });

  it('INSERT and UPDATE forms render no notes field, only the submitter note', async () => {
    for (const [op, data] of [['INSERT', { member_id: 'm1' }], ['UPDATE', original]] as const) {
      TestBed.resetTestingModule();
      const { p, host } = await render(op, data);
      expect(p.allowedFields).not.toContain('notes');
      expect(host.querySelector('[data-field="notes"]')).toBeNull();
      expect(host.querySelector('[name="submitterNote"]')).not.toBeNull();
    }
  });
});

describe('ProposalPanelComponent hints', () => {
  async function render(tableName: ProposalPanelComponent['tableName'], operation: 'INSERT' | 'UPDATE', loggedInName = '') {
    await TestBed.configureTestingModule({
      imports: [ProposalPanelComponent],
      providers: [
        { provide: SupabaseService, useValue: { getSessionOnce: () => Promise.resolve(null) } },
        { provide: ProposalService, useValue: { submit: () => Promise.resolve() } },
        { provide: CompanyService, useValue: { getAll: () => Promise.resolve([]) } },
        { provide: AnalyticsService, useValue: { trackEvent: () => {} } },
        provideRouter([]),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ProposalPanelComponent);
    const p = fixture.componentInstance;
    p.tableName = tableName;
    p.operation = operation;
    p.originalData = {};
    fixture.detectChanges();
    await fixture.whenStable();
    p.loggedInName = loggedInName;
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  const scopeHint = (host: HTMLElement) => host.querySelector('[data-testid="taiwan-scope-hint"]');
  const notifyHint = (host: HTMLElement) => host.querySelector('[data-testid="guest-notify-hint"]');

  for (const table of ['groups', 'members'] as const) {
    it(`INSERT ${table} shows the Taiwan-scope hint`, async () => {
      const host = await render(table, 'INSERT');
      expect(scopeHint(host)?.textContent).toContain('Idol Maps 目前只收錄以台灣為主要活動地的團體與成員');
    });
  }

  it('no Taiwan-scope hint on UPDATE or on other tables', async () => {
    expect(scopeHint(await render('groups', 'UPDATE'))).toBeNull();
    TestBed.resetTestingModule();
    expect(scopeHint(await render('companies', 'INSERT'))).toBeNull();
  });

  it('guests see the review-notification hint, signed-in users do not', async () => {
    expect(notifyHint(await render('groups', 'INSERT'))?.textContent).toContain('登入後投稿才會收到審核結果通知');
    TestBed.resetTestingModule();
    expect(notifyHint(await render('groups', 'INSERT', 'tester'))).toBeNull();
  });
});

describe('ProposalPanelComponent month-only member birthdate', () => {
  async function memberPanel(operation: 'INSERT' | 'UPDATE', originalData: Record<string, any> | null) {
    const submit = jasmine.createSpy('submit').and.returnValue(Promise.resolve());
    const supabase = { getSessionOnce: () => Promise.resolve(null) };
    const analytics = { trackEvent: () => {} };
    const el = { nativeElement: { querySelector: () => null } };
    const p = new ProposalPanelComponent(supabase as any, { submit } as any, null as any, null as any, el as any, analytics as any);
    p.tableName = 'members';
    p.operation = operation;
    if (operation === 'UPDATE') p.recordId = 'm1';
    p.originalData = originalData ?? {};
    p.requiredFields = ['name'];
    await p.ngOnInit();
    p.loggedInName = 'tester';
    return { p, proposed: () => submit.calls.mostRecent()?.args[0].proposed_data, submit };
  }

  it('proposes MM-00 for a new member when only the month is chosen (selects give strings)', async () => {
    const { p, proposed } = await memberPanel('INSERT', null);
    p.formData['name'] = '八尋';
    p.birthdateMonth = '6' as any; // day select never touched: still the number 0
    await p.submitProposal();
    expect(p.error).toBe('');
    expect(proposed().birthdate).toBe('06-00');
  });

  it('proposes MM-00 when a member without a birthdate gets only a month', async () => {
    const { p, proposed } = await memberPanel('UPDATE', { id: 'm1', name: '八尋', birthdate: null });
    p.birthdateMonth = 6; p.birthdateDay = 0;
    await p.submitProposal();
    expect(p.error).toBe('');
    expect(proposed().birthdate).toBe('06-00');
  });

  it('still proposes a full MM-DD unchanged', async () => {
    const { p, proposed } = await memberPanel('UPDATE', { id: 'm1', name: '八尋', birthdate: null });
    p.birthdateMonth = '2' as any; p.birthdateDay = '9' as any;
    await p.submitProposal();
    expect(proposed().birthdate).toBe('02-09');
  });

  it('keeps an existing birthdate when another field is edited', async () => {
    for (const birthdate of ['06-00', '06-05']) {
      const { p, proposed } = await memberPanel('UPDATE', { id: 'm1', name: '八尋', birthdate, nickname: null });
      p.formData['nickname'] = '小八';
      await p.submitProposal();
      expect(p.error).toBe('');
      expect(proposed().nickname).toBe('小八');
      expect(proposed().birthdate ?? birthdate).toBe(birthdate);
    }
  });

  it('leaves birthdate out when no month is chosen, so approval keeps the original', async () => {
    const { p, proposed } = await memberPanel('UPDATE', { id: 'm1', name: '八尋', birthdate: '06-05', nickname: null });
    p.birthdateMonth = 0; p.birthdateDay = 0;
    p.formData['nickname'] = '小八';
    await p.submitProposal();
    expect('birthdate' in proposed()).toBeFalse();
  });
});
