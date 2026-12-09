import { Injectable, inject } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { normalizeMemberColor } from './collection-color.utils';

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
