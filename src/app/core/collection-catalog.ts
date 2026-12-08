/**
 * idolmaps COLLECTION card catalogue: pure, framework-free.
 *
 * A card is identified by its member id (one base card per member), never by
 * a name or a photo URL, so renames and new photos keep existing collections.
 */
import { normalizeMemberColor } from './collection-color.utils';
import { isPublicMemberRecord } from './public-record.utils';

export interface CollectionCard {
  /** Stable card id. Base edition: the member id. */
  id: string;
  memberId: string;
  name: string;
  roman: string | null;
  /** Current groups, name order. Empty for solo members and for members who are no longer current. */
  groups: readonly { id: string; name: string }[];
  /** Last group of a member who is no longer current (graduated, or the group disbanded); null when unknown. */
  formerGroup?: string | null;
  /**
   * Overseas group a non-current member is still active in (history row with external_country, no
   * group_id, not left). Such a member is not current (108 / 122 rule) but has not graduated either:
   * the card says 海外活動中 instead of 已畢業 (IDOL-049 R1). Null for current members.
   */
  overseasGroup?: string | null;
  /** Normalised `#rrggbb`, or null when the member has no (usable) colour. */
  color: string | null;
  colorName: string | null;
  /** Null when there is no photo or the card is disabled (taken down). */
  photo: string | null;
  /** Current member (same rule as 顏控9選). Non-current cards are drawn only in the 包含畢業 scope. */
  isCurrent: boolean;
  /** Disabled cards are never drawn and never show their photo. */
  active: boolean;
  shareEligible: boolean;
}

export interface CatalogGroup {
  id: string;
  name: string;
  /** Ids of the drawable cards in this group. */
  cardIds: readonly string[];
}

export interface Catalog {
  cards: ReadonlyMap<string, CollectionCard>;
  /** Every drawable card id: current, active, with a photo. Goals and the book count this pool. */
  pool: readonly string[];
  /** The 包含畢業 scope: every active card with a photo, current or not (顏控9選's 包含畢業 set). */
  allPool: readonly string[];
  /** Groups with at least one drawable card, in a neutral (name) order. */
  groups: readonly CatalogGroup[];
  /** 'rpc' once migration 122 is live; 'fallback' reads the 顏控9選 candidates. */
  source: 'rpc' | 'fallback';
}

/** Row of get_collection_cards() (migration 122). */
export interface CardRow {
  id: string;
  name: string;
  name_roman: string | null;
  photo_url: string | null;
  color: string | null;
  color_name: string | null;
  group_ids: string[] | null;
  group_names: string[] | null;
  is_current: boolean | null;
  card_status: string | null;
  share_eligible: boolean | null;
  /** Migration 123: last group of a non-current member. Missing on 122 alone. */
  former_group?: string | null;
  /** Migration 123: overseas group a non-current member is still active in. */
  overseas_group?: string | null;
}

/** history row with an overseas group (external_country set, no group_id), as read by the fallback. */
export interface OverseasRow {
  member_id: string;
  external_group_name: string | null;
  status: string | null;
  left_at: string | null;
  joined_at: string | null;
  is_approved: boolean | null;
}

/** History statuses that count as still being in a group (same set as migration 108). */
const ONGOING = new Set(['active', 'trainee', 'concurrent', 'support']);

/**
 * Member id → overseas group they are still active in on `today` (Taipei `YYYY-MM-DD`), the latest
 * joined when several. Same row rule as 108's "current", applied to overseas rows.
 */
export function overseasGroups(rows: readonly OverseasRow[], today: string): Map<string, string> {
  const latest = new Map<string, { name: string; joined: string }>();
  for (const r of rows) {
    const name = r.external_group_name?.trim();
    if (!name || r.is_approved === false || !ONGOING.has(r.status ?? '')) continue;
    if (r.left_at && r.left_at.slice(0, 10) < today) continue;
    const joined = r.joined_at ?? '';
    const seen = latest.get(r.member_id);
    if (!seen || joined > seen.joined) latest.set(r.member_id, { name, joined });
  }
  return new Map([...latest].map(([id, v]) => [id, v.name]));
}

/** Today in Taipei, `YYYY-MM-DD` (the date every "current" rule uses). */
export const taipeiToday = (now = new Date()) => new Date(now.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);

/** Row of get_sukigao_candidates() (migration 108): no group ids, no colour names, no card status. */
export interface CandidateRow {
  id: string;
  name: string;
  name_roman: string | null;
  nickname?: string | null;
  photo_url: string | null;
  color: string | null;
  group_names: string[] | null;
  is_current?: boolean | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isCardId = (value: unknown): value is string => typeof value === 'string' && UUID.test(value);

/** Site path that opens one card in the collection book (IDOL-042). */
export const cardPath = (id: string) => `/collection?card=${encodeURIComponent(id)}`;

const cleanPhoto = (url: string | null | undefined) => url?.trim() || null;

/** A member with two current history rows in one group must still count once toward its progress. */
const uniqueGroups = (groups: { id: string; name: string }[]) => groups.filter((g, i) => groups.findIndex(o => o.id === g.id) === i);

/** Card rows from migration 122. Rows with a malformed id are dropped. */
export function cardsFromRpc(rows: readonly CardRow[]): CollectionCard[] {
  return rows.filter(r => isCardId(r.id) && isPublicMemberRecord(r)).map(r => {
    const ids = r.group_ids ?? [];
    const names = r.group_names ?? [];
    const active = (r.card_status ?? 'active') === 'active';
    return {
      id: r.id,
      memberId: r.id,
      name: r.name.trim(),
      roman: r.name_roman,
      groups: uniqueGroups(ids.map((id, i) => ({ id, name: names[i] ?? '' })).filter(g => isCardId(g.id) && g.name)),
      formerGroup: r.is_current === true ? null : r.former_group?.trim() || null,
      overseasGroup: r.is_current === true ? null : r.overseas_group?.trim() || null,
      color: normalizeMemberColor(r.color),
      colorName: r.color_name?.trim() || null,
      photo: active ? cleanPhoto(r.photo_url) : null,
      isCurrent: r.is_current === true,
      active,
      shareEligible: active && r.share_eligible !== false,
    };
  });
}

/**
 * Before migration 122: the 顏控9選 candidates, with group ids looked up by
 * name (group names are unique today) and colour names from `members`.
 * Every card counts as active and shareable.
 */
export function cardsFromFallback(
  rows: readonly CandidateRow[],
  groupIdByName: ReadonlyMap<string, string>,
  colorNames: ReadonlyMap<string, string | null>,
  overseas: ReadonlyMap<string, string> = new Map(),
): CollectionCard[] {
  return rows.filter(r => isCardId(r.id) && isPublicMemberRecord(r)).map(r => {
    const isCurrent = r.is_current !== false;
    // For former members the RPC returns their last group; that is not a current group.
    const groups = isCurrent
      ? uniqueGroups((r.group_names ?? [])
          .map(name => ({ id: groupIdByName.get(name) ?? '', name }))
          .filter(g => g.id)
          .sort((a, b) => a.name.localeCompare(b.name)))
      : [];
    return {
      id: r.id,
      memberId: r.id,
      name: r.name.trim(),
      roman: r.name_roman,
      groups,
      formerGroup: isCurrent ? null : r.group_names?.[0]?.trim() || null,
      overseasGroup: isCurrent ? null : overseas.get(r.id) ?? null,
      color: normalizeMemberColor(r.color),
      colorName: colorNames.get(r.id)?.trim() || null,
      photo: cleanPhoto(r.photo_url),
      isCurrent,
      active: true,
      shareEligible: true,
    };
  });
}

export type PoolScope = 'current' | 'all';

const hasCard = (card: CollectionCard) => card.active && !!card.photo;
export const isDrawable = (card: CollectionCard) => card.isCurrent && hasCard(card);

export function buildCatalog(cards: readonly CollectionCard[], source: Catalog['source']): Catalog {
  const byId = new Map(cards.map(c => [c.id, c]));
  const pool = [...byId.values()].filter(isDrawable).map(c => c.id);
  const groups = new Map<string, { name: string; cardIds: string[] }>();
  for (const id of pool) {
    for (const g of byId.get(id)!.groups) {
      const entry = groups.get(g.id) ?? { name: g.name, cardIds: [] };
      entry.cardIds.push(id);
      groups.set(g.id, entry);
    }
  }
  return {
    cards: byId,
    pool,
    allPool: [...byId.values()].filter(hasCard).map(c => c.id),
    groups: [...groups].map(([id, g]) => ({ id, ...g })).sort((a, b) => a.name.localeCompare(b.name, 'ja')),
    source,
  };
}

/**
 * The pool a pack draws from: everyone in the scope, or one group. A group pack is always its current
 * members, whatever the scope. Unknown group → empty.
 */
export function packPool(catalog: Catalog, groupId: string | null, scope: PoolScope = 'current'): readonly string[] {
  if (!groupId) return scope === 'all' ? catalog.allPool : catalog.pool;
  return catalog.groups.find(g => g.id === groupId)?.cardIds ?? [];
}

/** Cards in name order: a neutral order, never popularity. */
export function byName(a: CollectionCard, b: CollectionCard): number {
  return a.name.localeCompare(b.name, 'ja');
}
