import { PACK_SIZE } from '../../core/collection-draw';
import { DEBUT_GLOW_MS, FLIP_ALL_MS, flipAllDuration, flipFx, MOTION, motionMode, newDrawId } from './collection-motion';

describe('collection motion', () => {
  it('lets reduced motion win over the quick-open preference', () => {
    expect(motionMode(true, true)).toBe('reduced');
    expect(motionMode(false, true)).toBe('fast');
    expect(motionMode(false, false)).toBe('full');
  });

  it('quick open skips the pack and deals the backs within 0.8 s', () => {
    const m = MOTION.fast;
    expect(m.skipPack).toBeTrue();
    expect(m.deal + m.stagger * 4).toBeLessThanOrEqual(800);
    expect(MOTION.full.skipPack || MOTION.reduced.skipPack).toBeFalse();
  });

  it('reduced motion has nothing that travels', () => {
    expect(MOTION.reduced.reduced).toBeTrue();
    expect(MOTION.reduced.deal + MOTION.reduced.stagger).toBe(0);
    expect(MOTION.reduced.flipStagger).toBe(0);
    expect(MOTION.reduced.flip).toBe(120); // the faces cross-fade
  });

  it('flip-all turns five cards in 900 ms, 120 ms apart (IDOL-021)', () => {
    const m = MOTION.full;
    expect(m.flipStagger).toBe(120);
    expect(flipAllDuration(m, Array(PACK_SIZE).fill(false))).toBe(FLIP_ALL_MS);
  });

  it('first-time cards get the debut, duplicates only develop (IDOL-022)', () => {
    expect(flipFx(MOTION.full, true)).toBe('debut');
    expect(flipFx(MOTION.full, false)).toBe('develop');
    // Quick open keeps its pace: the whiteout, no anticipation.
    expect(flipFx(MOTION.fast, true)).toBe('develop');
  });

  it('reduced motion switches every flip effect off, NEW or not', () => {
    expect(flipFx(MOTION.reduced, true)).toBe('none');
    expect(flipFx(MOTION.reduced, false)).toBe('none');
  });

  it('flip-all with first-time cards, glow included, stays under 1.8 s', () => {
    const m = MOTION.full;
    const worst = flipAllDuration(m, Array(PACK_SIZE).fill(true)) + DEBUT_GLOW_MS;
    expect(worst).toBeLessThan(1800);
  });

  it('mints a different draw id every time', () => {
    expect(new Set(Array.from({ length: 100 }, newDrawId)).size).toBe(100);
  });
});
