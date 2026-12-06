import type { OpenPhase } from '../../core/collection-open-flow';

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
  /** A first-time card holds its turn this long while the stage dims and light falls (IDOL-022 E); 0: no debut. */
  debut: number;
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

/** How long a debut's glow and rim outlast its turn (collection-card.component.css: 890 + 360 ms vs 500 + 420 ms). */
export const DEBUT_GLOW_MS = 330;

/**
 * "Flip all" over the face-down cards in turning order (true = first time collected): card k starts
 * k staggers in and takes one flip, a first-time card its debut on top. Ends when the last one is up.
 */
export const flipAllDuration = (m: Motion, fresh: readonly boolean[]) =>
  fresh.reduce((end, isNew, k) => Math.max(end, m.flipStagger * k + m.flip + (isNew ? m.debut : 0)), 0);

/**
 * What a card does as it turns on the stage (IDOL-022, Ui's C + E): every card starts near-white and
 * develops into the photo; a first-time card also gets the debut (anticipation, glow, rim) instead of a
 * glow of its own. Reduced motion: none, the faces only cross-fade.
 */
export type FlipFx = 'none' | 'develop' | 'debut';

export const flipFx = (m: Motion, isNew: boolean): FlipFx =>
  m.reduced ? 'none' : isNew && m.debut > 0 ? 'debut' : 'develop';

/** From the tap to the card face up: one flip, a first-time card's debut first. A second tap on it waits this long. */
export const turnTime = (m: Motion, isNew: boolean) => m.flip + (flipFx(m, isNew) === 'debut' ? m.debut : 0);

/** How long the light through the glass runs as the backs land (collection-card.component.css: glass, 540 + 1600 ms). */
export const BACK_GLASS_MS = 2140;

/**
 * A face-down card's idle loop (IDOL-024, Ui's A + B): it floats and its window breathes once the row has
 * landed, the landing light included, and stops the moment it starts to turn. Never under reduced motion.
 */
export const backIdles = (m: Motion, phase: OpenPhase, landed: boolean, up: boolean) =>
  !m.reduced && phase === 'reveal' && landed && !up;

export type MotionMode = 'full' | 'fast' | 'reduced';

export const MOTION: Record<MotionMode, Motion> = {
  // IDOL-021 prototype: backs land in 360 ms, 35 ms apart; flip-all turns five cards within FLIP_ALL_MS.
  // IDOL-022: a first-time card waits 500 ms before it turns. Quick open keeps its pace: no debut.
  full: { focus: 320, deal: 360, stagger: 35, flip: 420, flipStagger: 120, debut: 500, imageGrace: 500, settle: 650, skipPack: false, reduced: false },
  fast: { focus: 0, deal: 220, stagger: 25, flip: 220, flipStagger: 40, debut: 0, imageGrace: 0, settle: 150, skipPack: true, reduced: false },
  // Reduced motion still waits for the tear; it cuts from the torn pack to the same row of card backs.
  reduced: { focus: 120, deal: 0, stagger: 0, flip: 120, flipStagger: 0, debut: 0, imageGrace: 400, settle: 200, skipPack: false, reduced: true },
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
