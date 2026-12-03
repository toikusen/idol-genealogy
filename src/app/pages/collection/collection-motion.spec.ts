import { MOTION, motionMode, newDrawId } from './collection-motion';

describe('collection motion', () => {
  it('lets reduced motion win over the quick-open preference', () => {
    expect(motionMode(true, true)).toBe('reduced');
    expect(motionMode(false, true)).toBe('fast');
    expect(motionMode(false, false)).toBe('full');
  });

  it('keeps quick open inside the 0.5–0.8 s target before the cards are ready', () => {
    const m = MOTION.fast;
    expect(m.focus + m.tear + m.rise + m.deal + m.stagger * 4).toBeLessThanOrEqual(800);
    const f = MOTION.full;
    const full = f.focus + f.tear + f.rise + f.deal + f.stagger * 4;
    expect(full).toBeGreaterThanOrEqual(1500);
    expect(full).toBeLessThanOrEqual(2500);
  });

  it('reduced motion has nothing that travels', () => {
    expect(MOTION.reduced.reduced).toBeTrue();
    expect(MOTION.reduced.tear + MOTION.reduced.rise + MOTION.reduced.deal).toBe(0);
  });

  it('mints a different draw id every time', () => {
    expect(new Set(Array.from({ length: 100 }, newDrawId)).size).toBe(100);
  });
});
