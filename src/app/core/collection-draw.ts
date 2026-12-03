/**
 * idolmaps COLLECTION draw engine: pure and framework-free.
 *
 * The one rule that matters: every member in a pool has the same chance.
 * Nothing here reads popularity, collection state or anything else about a
 * member; a pool is a list of ids and a draw is a uniform sample of it.
 */

export const PACK_SIZE = 5;

/** Returns a float in [0, 1). `Math.random` in the app, a seeded one in tests. */
export type Rng = () => number;

/**
 * Draws up to `size` distinct ids from `pool`, uniformly, without replacement.
 *
 * - Duplicate ids in `pool` are collapsed first, so a member listed twice
 *   (e.g. in two groups) gets no extra weight.
 * - A pool smaller than `size` yields the whole pool, shuffled.
 * - The result is final: callers decide it before any animation starts.
 */
export function drawPack(pool: readonly string[], size: number = PACK_SIZE, rng: Rng = Math.random): string[] {
  const ids = [...new Set(pool)];
  const count = Math.max(0, Math.min(Math.floor(size), ids.length));
  // Partial Fisher–Yates: only the first `count` slots need settling.
  for (let i = 0; i < count; i++) {
    const j = i + Math.floor(rng() * (ids.length - i));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, count);
}
