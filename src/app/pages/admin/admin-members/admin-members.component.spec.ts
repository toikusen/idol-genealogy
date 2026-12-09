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
  const setup = (colorsSave: () => Promise<void>) => {
    const order: string[] = [];
    const memberService = { update: async () => { order.push('update'); }, getAll: async () => [] };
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
});
