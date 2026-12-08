/**
 * idolmaps COLLECTION goals (IDOL-040): pure, framework-free.
 *
 * Goals are read off the collection and the catalogue every time; nothing is
 * stored. When the pool shrinks (graduations, takedowns) a goal can go back to
 * unreached, and the page simply shows what is true now.
 */
import type { Catalog } from './collection-catalog';

export type GoalKind = 'members' | 'groups';

/** Milestones below "all". A milestone at or above the pool's total is dropped: "all" covers it. */
export const GOAL_THRESHOLDS: Readonly<Record<GoalKind, readonly number[]>> = {
  members: [25, 50, 100, 200],
  groups: [1, 5, 10, 30],
};

export interface GoalTier {
  threshold: number;
  /** The last tier: every card in the pool, or every group. */
  all: boolean;
  reached: boolean;
}

export interface GoalStatus {
  kind: GoalKind;
  value: number;
  total: number;
  tiers: readonly GoalTier[];
  /** First tier not reached yet; null when everything is reached (or there is nothing to collect). */
  next: GoalTier | null;
}

/** A tier that a pack has just reached. `threshold` is 'all' for the last tier. */
export interface ReachedGoal {
  goal: GoalKind;
  threshold: number | 'all';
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

function status(kind: GoalKind, value: number, total: number, thresholds: readonly number[]): GoalStatus {
  if (total <= 0) return { kind, value, total, tiers: [], next: null };
  const tiers = [...thresholds.filter(t => t > 0 && t < total), total].map((threshold, i, all) => ({
    threshold,
    all: i === all.length - 1,
    reached: value >= threshold,
  }));
  return { kind, value, total, tiers, next: tiers.find(t => !t.reached) ?? null };
}

/** Both goals, members first. */
export function collectionGoals(
  catalog: Catalog,
  entries: Entries,
  thresholds: Readonly<Record<GoalKind, readonly number[]>> = GOAL_THRESHOLDS,
): GoalStatus[] {
  const v = goalValues(catalog, entries);
  return (['members', 'groups'] as const).map(kind => status(kind, v[kind].value, v[kind].total, thresholds[kind]));
}

/** Tiers reached after a pack that were not reached before it, same catalogue for both. */
export function goalsReached(
  catalog: Catalog,
  before: Entries,
  after: Entries,
  thresholds: Readonly<Record<GoalKind, readonly number[]>> = GOAL_THRESHOLDS,
): ReachedGoal[] {
  const was = collectionGoals(catalog, before, thresholds);
  return collectionGoals(catalog, after, thresholds).flatMap((goal, g) =>
    goal.tiers
      .filter((tier, i) => tier.reached && !was[g].tiers[i]?.reached)
      .map(tier => ({ goal: goal.kind, threshold: tier.all ? ('all' as const) : tier.threshold })));
}
