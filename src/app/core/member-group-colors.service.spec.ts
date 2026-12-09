import { TestBed } from '@angular/core/testing';
import { SupabaseService } from './supabase.service';
import { groupColorChanges, groupColorDiff, groupColorLogProposal, groupColorSummary, MemberGroupColorsService } from './member-group-colors.service';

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

describe('group colour change log', () => {
  const log = (operation: 'INSERT' | 'UPDATE' | 'DELETE', extra: object = {}) => ({
    operation, group_id: 'g1', color: '#ff0000', color_name: '煙花紅', old_color: null, old_color_name: null,
    created_at: '2026-12-09T16:22:08Z', ...extra,
  });

  it('turns an audit row into an approved entry the edit history can list', () => {
    const p = groupColorLogProposal(log('INSERT'), 'm1');
    expect(p).toEqual(jasmine.objectContaining({
      table_name: 'member_group_colors', record_id: 'm1', operation: 'INSERT', status: 'approved',
      submitter_name: '管理員', reviewed_at: '2026-12-09T16:22:08Z', created_at: '2026-12-09T16:22:08Z',
    }));
    expect(p.proposed_data).toEqual({ group_id: 'g1', color: '#ff0000', color_name: '煙花紅' });
    // Each row gets its own id even when two changes share a timestamp in different groups.
    expect(p.id).not.toBe(groupColorLogProposal(log('INSERT', { group_id: 'g2' }), 'm1').id);
  });

  it('describes add, change and removal with colour names and codes, never ids', () => {
    const add = groupColorLogProposal(log('INSERT'), 'm1');
    const change = groupColorLogProposal(log('UPDATE', { old_color: '#0000ff', old_color_name: null }), 'm1');
    const remove = groupColorLogProposal(log('DELETE', { color: null, color_name: null, old_color: '#ff0000', old_color_name: '煙花紅' }), 'm1');
    expect(groupColorDiff(add)).toEqual([{ key: 'color', label: '團體內代表色', oldValue: '—', newValue: '煙花紅 #ff0000' }]);
    expect(groupColorDiff(change)).toEqual([{ key: 'color', label: '團體內代表色', oldValue: '#0000ff', newValue: '煙花紅 #ff0000' }]);
    expect(groupColorDiff(remove)).toEqual([{ key: 'color', label: '團體內代表色', oldValue: '煙花紅 #ff0000', newValue: '—' }]);
    expect(groupColorSummary(add, '幻波SYNC')).toBe('新增了幻波SYNC的團體內代表色「煙花紅 #ff0000」');
    expect(groupColorSummary(change, '幻波SYNC')).toBe('更新了幻波SYNC的團體內代表色「#0000ff」→「煙花紅 #ff0000」');
    expect(groupColorSummary(remove, '幻波SYNC')).toBe('刪除了幻波SYNC的團體內代表色「煙花紅 #ff0000」');
    expect(groupColorSummary(add, undefined)).toBe('新增了團體內代表色「煙花紅 #ff0000」');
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
    const rpc = jasmine.createSpy('rpc').and.callFake((fn: string, args: unknown) => {
      calls.push(['rpc', [fn, args]]);
      return Promise.resolve(results[`rpc:${fn}`] ?? { data: null, error: null });
    });
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: { client: { from, rpc } } }] });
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

  it('changeLog reads the public RPC and lists each change', async () => {
    const { service, calls } = setup({ 'rpc:get_member_group_color_logs': { data: [
      { operation: 'INSERT', group_id: 'g1', color: '#ff0000', color_name: null, old_color: null, old_color_name: null, created_at: '2026-12-09T16:22:08Z' },
    ], error: null } });
    const out = await service.changeLog('m1');
    expect(calls).toContain(['rpc', ['get_member_group_color_logs', { p_member_id: 'm1' }]]);
    expect(out.length).toBe(1);
    expect(out[0].table_name).toBe('member_group_colors');
  });

  it('changeLog is empty when the RPC is missing (129 not applied) or fails', async () => {
    const { service } = setup({ 'rpc:get_member_group_color_logs': { data: null, error: { code: 'PGRST202' } } });
    expect(await service.changeLog('m1')).toEqual([]);
  });

  it('save upserts by (member_id, group_id) and deletes removed groups', async () => {
    const { service, calls } = setup({});
    await service.save('m', [{ group_id: 'g1', color: '#111111', color_name: null }], [{ group_id: 'g2', color: '#222222', color_name: '紫' }], new Set(['g1', 'g2']));
    expect(calls).toContain(['upsert', [[{ member_id: 'm', group_id: 'g2', color: '#222222', color_name: '紫' }], { onConflict: 'member_id,group_id' }]]);
    expect(calls).toContain(['in', ['group_id', ['g1']]]);
  });
});
