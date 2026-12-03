import { cardGrid, SHARE_SIZE, wrapLines } from './collection-share-image';

/** Every glyph 10 px wide. */
const mono = { measureText: (t: string) => ({ width: Array.from(t).length * 10 }) as TextMetrics };

describe('share image layout', () => {
  it('keeps the two formats at their platform sizes', () => {
    expect(SHARE_SIZE.x).toEqual({ w: 1200, h: 630 });
    expect(SHARE_SIZE.story).toEqual({ w: 1080, h: 1920 });
  });

  for (const n of [1, 2, 5, 8]) {
    it(`fits ${n} card(s) inside the area, 55:85, without overlap`, () => {
      const area = { x: 450, y: 52, w: 700, h: 526 };
      const rects = cardGrid(n, area, 16);
      expect(rects.length).toBe(n);
      for (const r of rects) {
        expect(r.x).toBeGreaterThanOrEqual(area.x);
        expect(r.y).toBeGreaterThanOrEqual(area.y - 1);
        expect(r.x + r.w).toBeLessThanOrEqual(area.x + area.w + 1);
        expect(r.y + r.h).toBeLessThanOrEqual(area.y + area.h + 1);
        expect(Math.abs(r.h / r.w - 85 / 55)).toBeLessThan(0.02);
      }
      for (let i = 0; i < rects.length; i++) {
        for (let j = i + 1; j < rects.length; j++) {
          const [a, b] = [rects[i], rects[j]];
          const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
          expect(apart).withContext(`${i} vs ${j}`).toBeTrue();
        }
      }
    });
  }

  it('uses two rows for a five-card pack in the X frame (bigger cards than one row)', () => {
    const rects = cardGrid(5, { x: 0, y: 0, w: 700, h: 526 }, 16);
    expect(new Set(rects.map(r => r.y)).size).toBe(2);
  });

  it('returns nothing for no cards', () => {
    expect(cardGrid(0, { x: 0, y: 0, w: 100, h: 100 }, 8)).toEqual([]);
  });
});

describe('wrapLines', () => {
  it('keeps a short name on one line', () => {
    expect(wrapLines(mono, 'ちゆ', 100, 2)).toEqual(['ちゆ']);
  });

  it('breaks long names, Latin runs included, and ellipsises past the last line', () => {
    expect(wrapLines(mono, 'ABCDEFGHIJ', 40, 2)).toEqual(['ABCD', 'EFG…']);
    expect(wrapLines(mono, 'ABCDEFGH', 40, 2)).toEqual(['ABCD', 'EFGH']);
  });

  it('never splits an astral character', () => {
    const lines = wrapLines(mono, '萬醬 𝚆𝚊𝚗-𝚌𝚑𝚊n', 50, 2);
    expect(lines.join('').includes('�')).toBeFalse();
    for (const line of lines) expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(line)).toBeFalse();
  });
});
