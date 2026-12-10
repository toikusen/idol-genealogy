import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { normalizeMemberColor } from './collection-color.utils';
import { Proposal } from '../models';
import { DiffField } from './proposal-diff.utils';

/** A member's colour in one group, when it differs from members.color (migration 128). */
export interface MemberGroupColor {
  group_id: string;
  color: string;
  color_name: string | null;
}

export interface MemberGroupColorsEdit {
  /** Groups the member has (or had) an approved history row in: the only groups an exception may name. */
  groups: { id: string; name: string }[];
  rows: MemberGroupColor[];
  /** Group names of the exceptions, so one whose group left `groups` still shows a name. */
  rowGroupNames: Record<string, string>;
}

/**
 * Rows to write and group ids to delete to turn `before` into `after`. Throws on an unusable colour, a
 * group the member is not in, or the same group twice, so a bad form never half-saves.
 */
export function groupColorChanges(
  before: readonly MemberGroupColor[], after: readonly MemberGroupColor[], allowedGroups: ReadonlySet<string>,
): { upserts: MemberGroupColor[]; deletes: string[] } {
  const seen = new Set<string>();
  const upserts: MemberGroupColor[] = [];
  for (const r of after) {
    if (!allowedGroups.has(r.group_id)) throw new Error('團體代表色：請選擇成員所屬的團體');
    if (seen.has(r.group_id)) throw new Error('團體代表色：同一團體只能設定一次');
    seen.add(r.group_id);
    const color = normalizeMemberColor(r.color);
    if (!color) throw new Error(`團體代表色格式錯誤：${r.color || '（空白）'}`);
    const row = { group_id: r.group_id, color, color_name: r.color_name?.trim() || null };
    const old = before.find(b => b.group_id === r.group_id);
    if (!old || old.color !== row.color || (old.color_name ?? null) !== row.color_name) upserts.push(row);
  }
  const deletes = before.filter(b => !seen.has(b.group_id)).map(b => b.group_id);
  return { upserts, deletes };
}

/** One member_group_colors change, as get_member_group_color_logs (migration 129) returns it. */
export interface GroupColorLog {
  operation: 'INSERT' | 'UPDATE' | 'DELETE';
  group_id: string;
  color: string | null;
  color_name: string | null;
  old_color: string | null;
  old_color_name: string | null;
  created_at: string;
}

const colourLabel = (color: unknown, name: unknown): string =>
  color ? (name ? `${name} ${color}` : String(color)) : '—';

/**
 * A colour change shaped as an approved proposal so the edit history can list it beside the others. Only staff
 * can change these colours, so it is credited to 管理員 like every direct staff edit (insert_approved_proposal).
 */
export function groupColorLogProposal(l: GroupColorLog, memberId: string): Proposal {
  return {
    id: `member_group_colors:${l.group_id}:${l.operation}:${l.created_at}`,
    table_name: 'member_group_colors', record_id: memberId, operation: l.operation,
    proposed_data: l.operation === 'DELETE' ? {} : { group_id: l.group_id, color: l.color, color_name: l.color_name },
    original_data: l.operation === 'INSERT' ? null : { group_id: l.group_id, color: l.old_color, color_name: l.old_color_name },
    reviewed_data: null, status: 'approved',
    submitter_id: null, submitter_name: '管理員', submitter_email: null, submitter_note: null, reviewer_note: null,
    created_at: l.created_at, reviewed_at: l.created_at, reviewed_by: null,
  };
}

/** The one diff row of a colour change: 「團體內代表色」 old → new, as names and codes. */
export function groupColorDiff(p: Proposal): DiffField[] {
  const before = p.original_data ?? {};
  const after = p.proposed_data ?? {};
  return [{ key: 'color', label: '團體內代表色', oldValue: colourLabel(before['color'], before['color_name']), newValue: colourLabel(after['color'], after['color_name']) }];
}

/** One-line summary for the member page's latest-edit line, e.g. 新增了幻波SYNC的團體內代表色「煙花紅 #ff0000」. */
export function groupColorSummary(p: Proposal, groupName: string | undefined): string {
  const [d] = groupColorDiff(p);
  const target = `${groupName ? `${groupName}的` : ''}團體內代表色`;
  if (p.operation === 'INSERT') return `新增了${target}「${d.newValue}」`;
  if (p.operation === 'DELETE') return `刪除了${target}「${d.oldValue}」`;
  return `更新了${target}「${d.oldValue}」→「${d.newValue}」`;
}

/** Admin read/write of member_group_colors. */
@Injectable({ providedIn: 'root' })
export class MemberGroupColorsService {
  private readonly supabase = inject(SupabaseService);

  /** The member's groups and exceptions, or null when the table is not there yet (128 not applied). */
  async forMember(memberId: string): Promise<MemberGroupColorsEdit | null> {
    const db = this.supabase.client;
    const [colors, history] = await Promise.all([
      db.from('member_group_colors').select('group_id,color,color_name,groups(name)').eq('member_id', memberId),
      db.from('history').select('group_id,groups(name)').eq('member_id', memberId).eq('is_approved', true).not('group_id', 'is', null),
    ]);
    if (colors.error || history.error) return null;
    const groups = new Map<string, string>();
    for (const h of (history.data ?? []) as unknown as { group_id: string; groups: { name: string } | null }[]) {
      if (h.groups?.name) groups.set(h.group_id, h.groups.name);
    }
    const rows = (colors.data ?? []) as unknown as (MemberGroupColor & { groups: { name: string } | null })[];
    return {
      groups: [...groups].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'ja')),
      rows: rows.map(({ group_id, color, color_name }) => ({ group_id, color, color_name })),
      rowGroupNames: Object.fromEntries(rows.filter(r => r.groups?.name).map(r => [r.group_id, r.groups!.name])),
    };
  }

  /**
   * The member's exceptions keyed by group id, for the public member page. Empty when the table is missing
   * or the read fails (the page then shows no swatch); rows with an unusable colour are dropped.
   */
  async byGroup(memberId: string): Promise<Record<string, MemberGroupColor>> {
    const { data, error } = await this.supabase.client.from('member_group_colors')
      .select('group_id,color,color_name').eq('member_id', memberId);
    if (error) return {};
    const out: Record<string, MemberGroupColor> = {};
    for (const r of (data ?? []) as MemberGroupColor[]) {
      const color = normalizeMemberColor(r.color);
      if (color) out[r.group_id] = { group_id: r.group_id, color, color_name: r.color_name?.trim() || null };
    }
    return out;
  }

  /** The member's colour changes for the public edit history; empty until migration 129 is applied or on error. */
  async changeLog(memberId: string): Promise<Proposal[]> {
    const { data, error } = await this.supabase.client.rpc('get_member_group_color_logs', { p_member_id: memberId });
    if (error) return [];
    return ((data ?? []) as GroupColorLog[]).map(l => groupColorLogProposal(l, memberId));
  }

  async save(memberId: string, before: readonly MemberGroupColor[], after: readonly MemberGroupColor[], allowedGroups: ReadonlySet<string>): Promise<void> {
    const { upserts, deletes } = groupColorChanges(before, after, allowedGroups);
    const db = this.supabase.client;
    if (upserts.length) {
      const { error } = await db.from('member_group_colors')
        .upsert(upserts.map(r => ({ member_id: memberId, ...r })), { onConflict: 'member_id,group_id' });
      if (error) throw error;
    }
    if (deletes.length) {
      const { error } = await db.from('member_group_colors').delete().eq('member_id', memberId).in('group_id', deletes);
      if (error) throw error;
    }
  }
}
