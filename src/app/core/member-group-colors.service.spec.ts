import { TestBed } from '@angular/core/testing';
import { SupabaseService } from './supabase.service';
import { groupColorChanges, MemberGroupColorsService } from './member-group-colors.service';

describe('groupColorChanges', () => {
  const allowed = new Set(['g1', 'g2', 'g3']);
  const before = [
    { group_id: 'g1', color: '#111111', color_name: '黒' },
    { group_id: 'g2', color: '#222222', color_name: null },
  ];

  it('writes only new or changed rows, normalised, and deletes the removed ones', () => {
    const { upserts, deletes } = groupColorChanges(before, [
      { group_id: 'g1', color: '#111111', color_name: ' 黒 ' },
      { group_id: 'g3', color: '#ABCDEF ', color_name: '' },
    ], allowed);
    expect(upserts).toEqual([{ group_id: 'g3', color: '#abcdef', color_name: null }]);
    expect(deletes).toEqual(['g2']);
  });

  it('rejects an unusable colour, a group the member is not in, and a group twice', () => {
    expect(() => groupColorChanges([], [{ group_id: 'g1', color: 'sparkly', color_name: null }], allowed)).toThrowError(/格式錯誤/);
    expect(() => groupColorChanges([], [{ group_id: 'gx', color: '#111111', color_name: null }], allowed)).toThrowError(/所屬的團體/);
    expect(() => groupColorChanges([], [
      { group_id: 'g1', color: '#111111', color_name: null }, { group_id: 'g1', color: '#222222', color_name: null },
    ], allowed)).toThrowError(/只能設定一次/);
  });
});

describe('MemberGroupColorsService', () => {
  const builder = (result: { data: unknown; error: unknown }, calls: [string, unknown[]][]) => {
    const q: Record<string, unknown> = {};
    for (const k of ['select', 'eq', 'not', 'in', 'delete', 'upsert']) {
      q[k] = (...args: unknown[]) => { calls.push([k, args]); return q; };
    }
    q['then'] = (ok: (v: unknown) => unknown) => Promise.resolve(result).then(ok);
    return q;
  };
  const setup = (results: Record<string, { data: unknown; error: unknown }>) => {
    const calls: [string, unknown[]][] = [];
    const from = jasmine.createSpy('from').and.callFake((t: string) => builder(results[t] ?? { data: null, error: null }, calls));
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: { client: { from } } }] });
    return { service: TestBed.inject(MemberGroupColorsService), calls };
  };

  it('forMember is null when the table is missing (128 not applied)', async () => {
    const { service } = setup({
      member_group_colors: { data: null, error: { code: '42P01' } },
      history: { data: [], error: null },
    });
    expect(await service.forMember('m')).toBeNull();
  });

  it("forMember lists the member's groups once, by name, with the exceptions", async () => {
    const { service, calls } = setup({
      member_group_colors: { data: [
        { group_id: 'g2', color: '#222222', color_name: null, groups: { name: 'Beta' } },
        { group_id: 'g9', color: '#999999', color_name: null, groups: { name: 'Old' } },
      ], error: null },
      history: { data: [
        { group_id: 'g2', groups: { name: 'Beta' } }, { group_id: 'g1', groups: { name: 'Alpha' } }, { group_id: 'g2', groups: { name: 'Beta' } },
      ], error: null },
    });
    expect(await service.forMember('m')).toEqual({
      groups: [{ id: 'g1', name: 'Alpha' }, { id: 'g2', name: 'Beta' }],
      rows: [{ group_id: 'g2', color: '#222222', color_name: null }, { group_id: 'g9', color: '#999999', color_name: null }],
      // g9's history row is no longer approved: its exception still carries the group's name.
      rowGroupNames: { g2: 'Beta', g9: 'Old' },
    });
    // Unapproved stints are not choosable (same rule as the disbanded-group read).
    expect(calls).toContain(['eq', ['is_approved', true]]);
  });

  it('byGroup maps each group to its exception, for the public member page', async () => {
    const { service, calls } = setup({
      member_group_colors: { data: [
        { group_id: 'g1', color: '#111111', color_name: '黒' },
        { group_id: 'g2', color: '#222222', color_name: null },
      ], error: null },
    });
    expect(await service.byGroup('m')).toEqual({
      g1: { group_id: 'g1', color: '#111111', color_name: '黒' },
      g2: { group_id: 'g2', color: '#222222', color_name: null },
    });
    expect(calls).toContain(['eq', ['member_id', 'm']]);
  });

  it('byGroup is empty when the table is missing or the read fails', async () => {
    const { service } = setup({ member_group_colors: { data: null, error: { code: '42P01' } } });
    expect(await service.byGroup('m')).toEqual({});
  });

  it('byGroup drops a row whose colour is unusable', async () => {
    const { service } = setup({ member_group_colors: { data: [{ group_id: 'g1', color: 'sparkly', color_name: 'x' }], error: null } });
    expect(await service.byGroup('m')).toEqual({});
  });

  it('save upserts by (member_id, group_id) and deletes removed groups', async () => {
    const { service, calls } = setup({});
    await service.save('m', [{ group_id: 'g1', color: '#111111', color_name: null }], [{ group_id: 'g2', color: '#222222', color_name: '紫' }], new Set(['g1', 'g2']));
    expect(calls).toContain(['upsert', [[{ member_id: 'm', group_id: 'g2', color: '#222222', color_name: '紫' }], { onConflict: 'member_id,group_id' }]]);
    expect(calls).toContain(['in', ['group_id', ['g1']]]);
  });
});
