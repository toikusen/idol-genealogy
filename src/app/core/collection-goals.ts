/**
 * idolmaps COLLECTION goals (IDOL-040): pure, framework-free.
 *
 * Goals are read off the collection and the catalogue every time; nothing is
 * stored. When the pool shrinks (graduations, takedowns) a goal can go back to
 * unreached, and the page simply shows what is true now.
 */
import type { Catalog } from './collection-catalog';

export type GoalKind = 'members' | 'groups';

/** A collection badge. `image` is a stem under public/: `<stem>.webp` and `<stem>.png` both exist. */
export interface GoalBadge {
  name: string;
  image: string;
}

/**
 * One badge per tier, "all" last. The milestones below "all" are the thresholds; one at or above the
 * pool's total is dropped and "all" covers it. Pictures: the owner's collection badges (IDOL-043),
 * 320 px (80 px and the 160 px dialog at 2x). /*.png and /*.webp are cached for 30 days: new art takes
 * a new -rN stem.
 */
export const GOAL_BADGES: Readonly<Record<GoalKind, readonly (GoalBadge & { threshold: number | 'all' })[]>> = {
  members: [
    { threshold: 25, name: '初次相遇', image: '/collection/badges/collect-members-25-r1' },
    { threshold: 50, name: '漸入佳境', image: '/collection/badges/collect-members-50-r1' },
    { threshold: 100, name: '百人收藏', image: '/collection/badges/collect-members-100-r1' },
    { threshold: 200, name: '收藏名家', image: '/collection/badges/collect-members-200-r1' },
    { threshold: 'all', name: '全員集合', image: '/collection/badges/collect-members-all-r1' },
  ],
  groups: [
    { threshold: 1, name: '第一團', image: '/collection/badges/collect-groups-1-r1' },
    { threshold: 5, name: '五團集滿', image: '/collection/badges/collect-groups-5-r1' },
    { threshold: 10, name: '十團集滿', image: '/collection/badges/collect-groups-10-r1' },
    { threshold: 30, name: '三十團集滿', image: '/collection/badges/collect-groups-30-r1' },
    { threshold: 'all', name: '全團制霸', image: '/collection/badges/collect-groups-all-r1' },
  ],
};

export type GoalBadges = typeof GOAL_BADGES;

const milestones = (badges: GoalBadges, kind: GoalKind) =>
  badges[kind].flatMap(b => (b.threshold === 'all' ? [] : [b.threshold]));

/** Milestones below "all", read off GOAL_BADGES. */
export const GOAL_THRESHOLDS: Readonly<Record<GoalKind, readonly number[]>> = {
  members: milestones(GOAL_BADGES, 'members'),
  groups: milestones(GOAL_BADGES, 'groups'),
};

export interface GoalTier {
  threshold: number;
  /** The last tier: every card in the pool, or every group. */
  all: boolean;
  reached: boolean;
  badge: GoalBadge;
}

export interface GoalStatus {
  kind: GoalKind;
  value: number;
  total: number;
  tiers: readonly GoalTier[];
  /** First tier not reached yet; null when everything is reached (or there is nothing to collect). */
  next: GoalTier | null;
  /** Highest tier reached; null before the first. */
  current: GoalTier | null;
}

/** A tier that a pack has just reached. `threshold` is 'all' for the last tier. */
export interface ReachedGoal {
  goal: GoalKind;
  threshold: number | 'all';
  badge: GoalBadge;
}

type Entries = Readonly<Record<string, unknown>>;

/** Collected cards still in the pool, and groups whose drawable cards are all collected. */
export function goalValues(catalog: Catalog, entries: Entries): Record<GoalKind, { value: number; total: number }> {
  return {
    members: { value: catalog.pool.filter(id => entries[id]).length, total: catalog.pool.length },
    groups: {
      value: catalog.groups.filter(g => g.cardIds.length > 0 && g.cardIds.every(id => entries[id])).length,
      total: catalog.groups.length,
    },
  };
}

function status(kind: GoalKind, value: number, total: number, badges: GoalBadges): GoalStatus {
  if (total <= 0) return { kind, value, total, tiers: [], next: null, current: null };
  const list = badges[kind];
  const last = list.find(b => b.threshold === 'all') ?? list[list.length - 1];
  const tiers: GoalTier[] = [
    ...list.filter(b => b.threshold !== 'all' && b.threshold > 0 && b.threshold < total)
      .map(b => ({ threshold: b.threshold as number, all: false, badge: b })),
    { threshold: total, all: true, badge: last },
  ].map(t => ({ ...t, badge: { name: t.badge.name, image: t.badge.image }, reached: value >= t.threshold }));
  return {
    kind, value, total, tiers,
    next: tiers.find(t => !t.reached) ?? null,
    current: [...tiers].reverse().find(t => t.reached) ?? null,
  };
}

/** Both goals, members first. */
export function collectionGoals(catalog: Catalog, entries: Entries, badges: GoalBadges = GOAL_BADGES): GoalStatus[] {
  const v = goalValues(catalog, entries);
  return (['members', 'groups'] as const).map(kind => status(kind, v[kind].value, v[kind].total, badges));
}

/** Tiers reached after a pack that were not reached before it, same catalogue for both. */
export function goalsReached(catalog: Catalog, before: Entries, after: Entries, badges: GoalBadges = GOAL_BADGES): ReachedGoal[] {
  const was = collectionGoals(catalog, before, badges);
  return collectionGoals(catalog, after, badges).flatMap((goal, g) =>
    goal.tiers
      .filter((tier, i) => tier.reached && !was[g].tiers[i]?.reached)
      .map(tier => ({ goal: goal.kind, threshold: tier.all ? ('all' as const) : tier.threshold, badge: tier.badge })));
}

/** GA parameter: '25', 'all'. A string either way, so one report column holds both. */
export const thresholdParam = (threshold: number | 'all'): string => String(threshold);
