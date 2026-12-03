/** Durations in ms. One table drives both the sequencer and the CSS (via custom properties). */
export interface Motion {
  focus: number; tear: number; rise: number; deal: number; stagger: number; flip: number;
  /** Longest the reveal waits for photos once the pack is open. */
  imageGrace: number;
  /** Beat between the last flip and the results layout. */
  settle: number;
  /** Fast mode flips the cards itself. */
  autoReveal: boolean;
  /** No travelling or rotating elements: fades only. */
  reduced: boolean;
}

export type MotionMode = 'full' | 'fast' | 'reduced';

export const MOTION: Record<MotionMode, Motion> = {
  // 320 + 480 + 380 + (480 + 4×70) ≈ 1.9 s to "cards ready to flip".
  full: { focus: 320, tear: 480, rise: 380, deal: 480, stagger: 70, flip: 360, imageGrace: 500, settle: 650, autoReveal: false, reduced: false },
  // 110 + 220 + 150 + (220 + 4×25) ≈ 0.8 s, then the cards flip themselves.
  fast: { focus: 110, tear: 220, rise: 150, deal: 220, stagger: 25, flip: 220, imageGrace: 250, settle: 150, autoReveal: true, reduced: false },
  // Reduced motion cuts straight from the sealed pack to the same row of card backs.
  reduced: { focus: 120, tear: 0, rise: 0, deal: 0, stagger: 0, flip: 150, imageGrace: 400, settle: 200, autoReveal: false, reduced: true },
};

/** Reduced motion wins over the fast-mode preference. */
export const motionMode = (reducedMotion: boolean, fast: boolean): MotionMode =>
  reducedMotion ? 'reduced' : fast ? 'fast' : 'full';

/** Resolves after `ms`, or rejects as soon as the run is aborted (skip, close, destroy). */
export function wait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(signal.reason);
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason); }, { once: true });
  });
}

export const nextFrame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));

/** Fresh id for one pack; the idempotency key of its single write. */
export function newDrawId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}
