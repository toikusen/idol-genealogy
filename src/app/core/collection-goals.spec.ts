import { Catalog } from './collection-catalog';
import { collectionGoals, GOAL_BADGES, GOAL_THRESHOLDS, goalsReached, goalValues, thresholdParam } from './collection-goals';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ids = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => id(from + i));

/** `pool` cards; groups given as id lists. Card details don't matter to goals. */
const catalog = (pool: string[], groups: string[][] = []): Catalog => ({
  cards: new Map(),
  pool,
  allPool: pool,
  groups: groups.map((cardIds, i) => ({ id: id(9000 + i), name: `G${i}`, cardIds })),
  disbanded: [],
  source: 'rpc',
});
const own = (list: string[]): Record<string, unknown> => Object.fromEntries(list.map(x => [x, { quantity: 1 }]));
const members = (c: Catalog, e: Record<string, unknown>) => collectionGoals(c, e)[0];
const groups = (c: Catalog, e: Record<string, unknown>) => collectionGoals(c, e)[1];
/** goalsReached without the badge, for the tier checks. */
const reached = (c: Catalog, before: Record<string, unknown>, after: Record<string, unknown>) =>
  goalsReached(c, before, after).map(({ goal, threshold }) => ({ goal, threshold }));

describe('collection goals', () => {
  it('uses the agreed thresholds', () => {
    expect(GOAL_THRESHOLDS.members).toEqual([25, 50, 100, 200]);
    expect(GOAL_THRESHOLDS.groups).toEqual([1, 5, 10, 30]);
  });

  it('member tiers: 25 / 50 / 100 / 200 / all (pool 295)', () => {
    const c = catalog(ids(1, 295));
    const g = members(c, {});
    expect(g.tiers.map(t => t.threshold)).toEqual([25, 50, 100, 200, 295]);
    expect(g.tiers.map(t => t.all)).toEqual([false, false, false, false, true]);
    expect(g.next?.threshold).toBe(25);
  });

  it('a tier is reached exactly at its threshold, not one below', () => {
    const c = catalog(ids(1, 295));
    expect(members(c, own(ids(1, 24))).next?.threshold).toBe(25);
    expect(members(c, own(ids(1, 25))).tiers[0].reached).toBeTrue();
    expect(members(c, own(ids(1, 25))).next?.threshold).toBe(50);
    expect(members(c, own(ids(1, 294))).next).toEqual(jasmine.objectContaining({ threshold: 295, all: true, reached: false }));
    const done = members(c, own(ids(1, 295)));
    expect(done.next).toBeNull();
    expect(done.tiers.every(t => t.reached)).toBeTrue();
  });

  it('drops milestones at or above the pool size: "all" covers them', () => {
    expect(members(catalog(ids(1, 200)), {}).tiers.map(t => t.threshold)).toEqual([25, 50, 100, 200]);
    expect(members(catalog(ids(1, 40)), {}).tiers.map(t => t.threshold)).toEqual([25, 40]);
    expect(groups(catalog([id(1)], [[id(1)]]), {}).tiers.map(t => t.threshold)).toEqual([1]);
  });

  it('an empty pool has no tiers and no next goal', () => {
    const g = members(catalog([]), {});
    expect(g.tiers).toEqual([]);
    expect(g.next).toBeNull();
  });

  it('counts only collected cards that are still in the pool', () => {
    const c = catalog(ids(1, 10));
    expect(goalValues(c, own([...ids(1, 3), id(500)])).members).toEqual({ value: 3, total: 10 });
  });

  it('counts a group as done only when every drawable card in it is collected', () => {
    const c = catalog(ids(1, 6), [ids(1, 2), ids(3, 5), [id(6)]]);
    expect(goalValues(c, own(ids(1, 4))).groups).toEqual({ value: 1, total: 3 });
    expect(groups(c, own(ids(1, 4))).next?.threshold).toBe(3);
    expect(groups(c, own(ids(1, 6))).next).toBeNull();
  });

  it('goes back when the pool changes: a newcomer reopens a finished group, and a smaller pool lowers the value', () => {
    const e = own(ids(1, 25));
    expect(members(catalog(ids(1, 30), [ids(1, 2)]), e).tiers[0].reached).toBeTrue();
    expect(groups(catalog(ids(1, 30), [ids(1, 2)]), e).value).toBe(1);

    // Two collected members graduate: 23 of a 28-card pool, the 25 tier shows unreached again.
    const shrunk = members(catalog(ids(3, 30)), e);
    expect(shrunk.value).toBe(23);
    expect(shrunk.tiers[0].reached).toBeFalse();
    expect(shrunk.next?.threshold).toBe(25);

    // A new member joins the finished group: it is no longer done.
    expect(groups(catalog([...ids(1, 30), id(31)], [[...ids(1, 2), id(31)]]), e).value).toBe(0);
  });

  describe('goalsReached', () => {
    it('reports the tiers a pack crossed, members first', () => {
      const c = catalog(ids(1, 60), [ids(1, 2), ids(50, 51)]);
      expect(reached(c, own(ids(3, 20)), own(ids(3, 24)))).toEqual([]);
      expect(reached(c, own(ids(3, 24)), own(ids(1, 26)))).toEqual([
        { goal: 'members', threshold: 25 },
        { goal: 'groups', threshold: 1 },
      ]);
    });

    it('reports "all" for the last tier', () => {
      const c = catalog(ids(1, 5), [ids(1, 5)]);
      expect(reached(c, own(ids(1, 4)), own(ids(1, 5)))).toEqual([
        { goal: 'members', threshold: 'all' },
        { goal: 'groups', threshold: 'all' },
      ]);
    });

    it('can report two member tiers at once on a small pool', () => {
      const c = catalog(ids(1, 26));
      expect(reached(c, own(ids(1, 24)), own(ids(1, 26)))).toEqual([
        { goal: 'members', threshold: 25 },
        { goal: 'members', threshold: 'all' },
      ]);
    });

    it('reports nothing for a pack of duplicates', () => {
      const c = catalog(ids(1, 60));
      expect(reached(c, own(ids(1, 25)), own(ids(1, 25)))).toEqual([]);
    });
  });

  describe('badges (IDOL-043)', () => {
    it('one badge per tier, five per goal, "all" last, each with its own collection picture', () => {
      for (const kind of ['members', 'groups'] as const) {
        expect(GOAL_BADGES[kind].length).toBe(5);
        expect(GOAL_BADGES[kind][4].threshold).toBe('all');
        expect(new Set(GOAL_BADGES[kind].map(b => b.name)).size).toBe(5);
        for (const b of GOAL_BADGES[kind]) expect(b.image).toBe(`/collection/badges/collect-${kind}-${b.threshold}-r1`);
      }
    });

    it('each tier carries its own badge; a small pool keeps the "all" badge for its last tier', () => {
      const big = members(catalog(ids(1, 295)), {});
      expect(big.tiers.map(t => t.badge.name)).toEqual(GOAL_BADGES.members.map(b => b.name));
      const small = members(catalog(ids(1, 40)), {});
      expect(small.tiers.map(t => t.badge.name)).toEqual(['初次相遇', '全員集合']);
    });

    it('current is the highest reached tier, null before the first', () => {
      const c = catalog(ids(1, 295));
      expect(members(c, own(ids(1, 24))).current).toBeNull();
      expect(members(c, own(ids(1, 60))).current?.badge.name).toBe('漸入佳境');
      expect(members(c, own(ids(1, 295))).current?.all).toBeTrue();
    });

    it('a reached goal names its badge', () => {
      const c = catalog(ids(1, 60), [ids(1, 2), ids(50, 51)]);
      expect(goalsReached(c, own(ids(3, 24)), own(ids(1, 25))).map(r => r.badge.name)).toEqual(['初次相遇', '第一團']);
    });

    it('GA threshold is always a string', () => {
      expect(thresholdParam(25)).toBe('25');
      expect(thresholdParam('all')).toBe('all');
    });
  });
});

describe('collection goals with the 包含畢業 scope (IDOL-046)', () => {
  it('a graduated card in allPool, collected or not, never moves a goal: the denominators stay current', () => {
    const c: Catalog = { ...catalog(ids(1, 25), [ids(1, 2)]), allPool: [...ids(1, 25), id(99)] };
    const without = collectionGoals(c, own(ids(1, 24)));
    const withGraduated = collectionGoals(c, own([...ids(1, 24), id(99)]));
    expect(withGraduated).toEqual(without);
    expect(withGraduated[0].total).toBe(25);
    expect(reached(c, own(ids(1, 24)), own([...ids(1, 24), id(99)]))).toEqual([]);
  });
});
