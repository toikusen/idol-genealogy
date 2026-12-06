import { PACK_SIZE } from '../../core/collection-draw';
import { BACK_GLASS_MS, backIdles, DEBUT_GLOW_MS, FLIP_ALL_MS, flipAllDuration, flipFx, MOTION, motionMode, newDrawId, turnTime } from './collection-motion';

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

  it('a tapped card ignores a second tap until it is up: 920 ms for a first-time card, one flip otherwise', () => {
    expect(turnTime(MOTION.full, true)).toBe(920);
    expect(turnTime(MOTION.full, false)).toBe(420);
    expect(turnTime(MOTION.fast, true)).toBe(220);
    expect(turnTime(MOTION.reduced, true)).toBe(120);
  });

  it('flip-all with first-time cards, glow included, stays under 1.8 s', () => {
    const m = MOTION.full;
    // DEBUT_GLOW_MS is a documented number, not generated: it mirrors the burst/rim delays in
    // collection-card.component.css (890 + 360 ms) minus debut + flip (500 + 420 ms). Change them together.
    const worst = flipAllDuration(m, Array(PACK_SIZE).fill(true)) + DEBUT_GLOW_MS;
    expect(worst).toBeLessThan(1800);
  });

  describe('face-down idle loop (IDOL-024)', () => {
    it('does not run before the row has landed', () => {
      expect(backIdles(MOTION.full, 'reveal', false, false)).toBeFalse();
      expect(backIdles(MOTION.full, 'sealed', true, false)).toBeFalse();
      expect(backIdles(MOTION.full, 'opening', true, false)).toBeFalse();
    });

    it('runs on a face-down card once the row has landed, quick open included', () => {
      expect(backIdles(MOTION.full, 'reveal', true, false)).toBeTrue();
      expect(backIdles(MOTION.fast, 'reveal', true, false)).toBeTrue();
    });

    it('stops as the card starts to turn, and in the results', () => {
      expect(backIdles(MOTION.full, 'reveal', true, true)).toBeFalse();
      expect(backIdles(MOTION.full, 'results', true, false)).toBeFalse();
    });

    it('never runs under reduced motion', () => {
      expect(backIdles(MOTION.reduced, 'reveal', true, false)).toBeFalse();
    });

    it('waits out the landing light, which outlasts the slowest deal', () => {
      // BACK_GLASS_MS mirrors the glass animation in collection-card.component.css (540 + 1600 ms).
      expect(BACK_GLASS_MS).toBe(2140);
      for (const m of [MOTION.full, MOTION.fast]) expect(m.deal + m.stagger * PACK_SIZE).toBeLessThan(BACK_GLASS_MS);
    });
  });

  it('mints a different draw id every time', () => {
    expect(new Set(Array.from({ length: 100 }, newDrawId)).size).toBe(100);
  });
});
