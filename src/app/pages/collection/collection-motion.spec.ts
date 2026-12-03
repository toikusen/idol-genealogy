import { MOTION, motionMode, newDrawId } from './collection-motion';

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
  });

  it('mints a different draw id every time', () => {
    expect(new Set(Array.from({ length: 100 }, newDrawId)).size).toBe(100);
  });
});
