import { TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { of } from 'rxjs';
import { AdminRoleService } from '../../../core/admin-role.service';
import { CompanyService } from '../../../core/company.service';
import { IgPhotoService } from '../../../core/ig-photo.service';
import { MemberGroupColorsService } from '../../../core/member-group-colors.service';
import { MemberService } from '../../../core/member.service';
import { ProposalService } from '../../../core/proposal.service';
import { SupabaseService } from '../../../core/supabase.service';
import { AdminMembersComponent } from './admin-members.component';

describe('AdminMembersComponent save with per-group colours (migration 128)', () => {
  const setup = (colorsSave: () => Promise<void>, getAll: () => Promise<unknown[]> = async () => []) => {
    const order: string[] = [];
    const memberService = { update: async () => { order.push('update'); }, getAll };
    const proposalService = { recordDirectEdit: jasmine.createSpy('recordDirectEdit').and.callFake(async () => { order.push('record'); }) };
    const colors = { save: jasmine.createSpy('save').and.callFake(async () => { order.push('colors'); return colorsSave(); }) };
    TestBed.configureTestingModule({
      imports: [AdminMembersComponent],
      providers: [
        { provide: MemberService, useValue: memberService },
        { provide: CompanyService, useValue: { getAll: async () => [] } },
        { provide: AdminRoleService, useValue: { isAdmin$: of(false) } },
        { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: new Map() } } },
        { provide: SupabaseService, useValue: {} },
        { provide: IgPhotoService, useValue: {} },
        { provide: ProposalService, useValue: proposalService },
        { provide: MemberGroupColorsService, useValue: colors },
      ],
    });
    const c = TestBed.createComponent(AdminMembersComponent).componentInstance;
    Object.assign(c, {
      isEdit: true, showModal: true, editing: { id: 'm1', name: 'A' }, groupColorGroups: [{ id: 'g1', name: 'G' }],
      groupColors: [{ group_id: 'g1', color: '#111111', color_name: null }],
    });
    return { c, order, proposalService, colors };
  };

  it('a failed colour save still records the member edit and says the member was saved', async () => {
    const { c, order, proposalService } = setup(() => Promise.reject(new Error('rls')));
    await c.save();
    expect(order).toEqual(['update', 'record', 'colors']);
    expect(proposalService.recordDirectEdit).toHaveBeenCalledTimes(1);
    expect(c.error).toBe('成員已儲存，團體代表色儲存失敗');
    expect(c.showModal).toBeTrue();
    expect(c.saving).toBeFalse();
  });

  it('a successful save closes the form', async () => {
    const { c, order } = setup(() => Promise.resolve());
    await c.save();
    expect(order).toEqual(['update', 'record', 'colors']);
    expect(c.error).toBe('');
    expect(c.showModal).toBeFalse();
  });

  it('a failed list reload after a failed colour save keeps the colour message', async () => {
    let calls = 0;
    // ngOnInit never runs here, so the only getAll is the reload in the colour-failure branch.
    const { c } = setup(() => Promise.reject(new Error('rls')), async () => { calls++; throw new Error('network'); });
    await c.save();
    expect(calls).toBe(1);
    expect(c.error).toBe('成員已儲存，團體代表色儲存失敗');
    expect(c.saving).toBeFalse();
  });

  it('an existing exception whose group left the approved history still saves', async () => {
    const { c, colors } = setup(() => Promise.resolve());
    const old = { group_id: 'gOld', color: '#333333', color_name: null };
    Object.assign(c, { groupColorGroups: [{ id: 'g1', name: 'G' }], groupColorsBefore: [old], groupColors: [{ ...old, color: '#444444' }] });
    await c.save();
    expect(c.error).toBe('');
    expect(colors.save).toHaveBeenCalledTimes(1);
    expect([...colors.save.calls.mostRecent().args[3]]).toContain('gOld');
    expect(c.showModal).toBeFalse();
  });

  it('an old exception shows its group name and keeps the section visible with no approved groups', () => {
    const { c } = setup(() => Promise.resolve());
    const old = { group_id: 'gOld', color: '#333333', color_name: null };
    Object.assign(c, { groupColorGroups: [], groupColorsBefore: [old], groupColors: [{ ...old }], groupColorNames: { gOld: 'Old Group' } });
    expect(c.groupName('gOld')).toBe('Old Group');
    expect(c.showGroupColors).toBeTrue();
    Object.assign(c, { groupColorsBefore: [], groupColors: [] });
    expect(c.showGroupColors).toBeFalse();
  });

  it('loadGroupColors keeps the exception group names from the service', async () => {
    const { c } = setup(() => Promise.resolve());
    const old = { group_id: 'gOld', color: '#333333', color_name: null };
    (TestBed.inject(MemberGroupColorsService) as any).forMember = async () => ({ groups: [], rows: [old], rowGroupNames: { gOld: 'Old Group' } });
    c.editing = { id: 'm1' } as any;
    await (c as any).loadGroupColors('m1');
    expect(c.groupName('gOld')).toBe('Old Group');
    expect(c.showGroupColors).toBeTrue();
  });

  it('shows a month-only birthdate as the month alone', () => {
    const { c } = setup(() => Promise.resolve());
    expect(c.formatBirthdate('06-00')).toBe('6月');
    expect(c.formatBirthdate('06-05')).toBe('6月5日');
  });

  it('keeps a month-only birthdate when another field is edited and saved', async () => {
    const update = jasmine.createSpy('update').and.returnValue(Promise.resolve());
    const { c } = setup(() => Promise.resolve());
    (TestBed.inject(MemberService) as any).update = update;
    c.birthdateMonth = 6;
    c.birthdateDay = 0;
    await c.save();
    expect(update.calls.mostRecent().args[1].birthdate).toBe('06-00');
  });

  it('offers the right number of days for the month even though the select gives a string', () => {
    const { c } = setup(() => Promise.resolve());
    const daysFor = (m: string) => { c.birthdateMonth = m as any; return c.days.length; };
    expect([daysFor('1'), daysFor('2'), daysFor('4'), daysFor('6'), daysFor('12')]).toEqual([31, 29, 30, 30, 31]);
    c.birthdateMonth = 2;
    expect(c.days.length).toBe(29);
  });
});

