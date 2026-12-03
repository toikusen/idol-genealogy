import { drawPack, PACK_SIZE } from './collection-draw';
import { createRng } from './sukigao-engine';

const pool = (n: number) => Array.from({ length: n }, (_, i) => `m${i}`);

describe('drawPack', () => {
  it('draws five distinct ids from a big enough pool', () => {
    const rng = createRng(1);
    for (let run = 0; run < 500; run++) {
      const pack = drawPack(pool(40), PACK_SIZE, rng);
      expect(pack.length).toBe(5);
      expect(new Set(pack).size).toBe(5);
    }
  });

  it('shrinks the pack to the pool when the pool is small', () => {
    const pack = drawPack(pool(3), 5, createRng(2));
    expect(pack.slice().sort()).toEqual(['m0', 'm1', 'm2']);
  });

  it('returns nothing for an empty pool or a non-positive size', () => {
    expect(drawPack([], 5)).toEqual([]);
    expect(drawPack(pool(10), 0)).toEqual([]);
    expect(drawPack(pool(10), -3)).toEqual([]);
  });

  it('gives a member listed twice no extra weight', () => {
    const rng = createRng(3);
    const counts: Record<string, number> = { a: 0, b: 0 };
    for (let run = 0; run < 20000; run++) counts[drawPack(['a', 'a', 'a', 'b'], 1, rng)[0]]++;
    expect(counts['a'] / 20000).toBeCloseTo(0.5, 1);
    expect(drawPack(['a', 'a', 'b'], 5, rng).length).toBe(2);
  });

  it('does not mutate the pool', () => {
    const input = pool(10);
    drawPack(input, 5, createRng(4));
    expect(input).toEqual(pool(10));
  });

  it('is the same draw for the same seed', () => {
    expect(drawPack(pool(50), 5, createRng(9))).toEqual(drawPack(pool(50), 5, createRng(9)));
  });

  // Distribution: 60 000 packs of 5 from 30 members. Every member should land
  // in a pack 5/30 of the time, and in each of the 5 slots equally often.
  it('gives every member the same chance, in every slot', () => {
    const size = 30;
    const runs = 60000;
    const rng = createRng(20261203);
    const perMember = new Array<number>(size).fill(0);
    const perSlot = Array.from({ length: PACK_SIZE }, () => new Array<number>(size).fill(0));
    for (let run = 0; run < runs; run++) {
      drawPack(pool(size), PACK_SIZE, rng).forEach((id, slot) => {
        const member = Number(id.slice(1));
        perMember[member]++;
        perSlot[slot][member]++;
      });
    }
    const chiSquare = (observed: number[], expected: number) =>
      observed.reduce((sum, o) => sum + (o - expected) ** 2 / expected, 0);
    // 29 degrees of freedom: the 99.9th percentile is 58.3. A weighted draw
    // (say one member at 1.2×) scores in the hundreds.
    expect(chiSquare(perMember, (runs * PACK_SIZE) / size)).toBeLessThan(58.3);
    for (const slot of perSlot) expect(chiSquare(slot, runs / size)).toBeLessThan(58.3);
  });
});
