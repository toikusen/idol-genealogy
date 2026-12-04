/**
 * Durations in ms around the tear. The tear itself (finish, seal off, stack
 * rising) has one fixed timing for every pack: core/collection-tear and
 * collection-pack.component.
 */
export interface Motion {
  /** The pack travels from the page to the middle of the stage. */
  focus: number;
  deal: number; stagger: number; flip: number;
  /** "Flip all": the gap between one card starting to turn and the next. */
  flipStagger: number;
  /** Longest the reveal waits for photos once the pack is open. */
  imageGrace: number;
  /** Beat between the last flip and the results layout. */
  settle: number;
  /** Quick open: no pack, straight to the card backs. */
  skipPack: boolean;
  /** No travelling or rotating elements: fades only, and the tear shows as a still line. */
  reduced: boolean;
}

/** Ui's budget for "flip all" on a five-card pack (IDOL-021): from the press to the last card face up. */
export const FLIP_ALL_MS = 900;

/** "Flip all" on `n` face-down cards: the last one starts `n - 1` staggers in and takes one flip. */
export const flipAllDuration = (m: Motion, n: number) => (n > 0 ? m.flipStagger * (n - 1) + m.flip : 0);

export type MotionMode = 'full' | 'fast' | 'reduced';

export const MOTION: Record<MotionMode, Motion> = {
  // IDOL-021 prototype: backs land in 360 ms, 35 ms apart; flip-all turns five cards within FLIP_ALL_MS.
  full: { focus: 320, deal: 360, stagger: 35, flip: 420, flipStagger: 120, imageGrace: 500, settle: 650, skipPack: false, reduced: false },
  fast: { focus: 0, deal: 220, stagger: 25, flip: 220, flipStagger: 40, imageGrace: 0, settle: 150, skipPack: true, reduced: false },
  // Reduced motion still waits for the tear; it cuts from the torn pack to the same row of card backs.
  reduced: { focus: 120, deal: 0, stagger: 0, flip: 120, flipStagger: 0, imageGrace: 400, settle: 200, skipPack: false, reduced: true },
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
