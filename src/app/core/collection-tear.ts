/**
 * Tearing the pack open by hand: the pure part of the gesture.
 *
 * Progress runs 0 → 1 along the tear line, from the notch to the far edge.
 * A drag that starts anywhere in the seal band and moves sideways tears; the
 * rip follows the pointer both ways while held, until it passes TEAR_DONE:
 * from then on it only goes forward (IDOL-027). Let go at or short of
 * TEAR_DONE and it springs shut in TEAR_BACK_MS; past it the rest tears by
 * itself in TEAR_RELEASE_MS. A tap never tears.
 */

/** Horizontal travel before a press in the seal band counts as tearing. */
export const TEAR_START_PX = 6;
/** Past this share (not at it) the tear locks: it can no longer close, and a release finishes it. */
export const TEAR_DONE = 0.5;
/** Time to tear the whole line when the button tears it; a part-torn line takes its share. */
export const TEAR_FINISH_MS = 220;
/** Let go past TEAR_DONE: the rest of the line tears in this long. */
export const TEAR_RELEASE_MS = 160;
/** Let go at or short of TEAR_DONE: the rip springs shut in this long. */
export const TEAR_BACK_MS = 300;
/** A short buzz as the tear completes, on devices that have one. */
export const TEAR_BUZZ_MS = 12;
/**
 * The seal band that takes a drag, in cqw (% of the pack's width): from the top edge down to this far
 * below the tear line, but never less than TEAR_BAND_MIN_PX below it, so a finger has room on a small pack.
 */
export const TEAR_BAND_CQW = 14;
export const TEAR_BAND_MIN_PX = 32;

/** Whether a press `y` px below the pack's top edge is in the seal band (`tearY` px: the tear line). */
export const inTearBand = (y: number, tearY: number, width: number) =>
  y >= 0 && y <= tearY + Math.max(TEAR_BAND_MIN_PX, (TEAR_BAND_CQW * width) / 100);

/**
 * What a moving press means, once it has moved far enough to tell:
 * more across than down tears (either way); anything else belongs to scrolling.
 */
export function tearIntent(dx: number, dy: number): 'tear' | 'scroll' | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) <= TEAR_START_PX) return null;
  return Math.abs(dx) > Math.abs(dy) ? 'tear' : 'scroll';
}

/**
 * Progress while dragging: travel in the drag's own direction (`dir`, +1 right / -1 left, fixed when the
 * tear starts) over the tear line's length. The pack has one notch, so the rip always runs notch → far
 * edge; a leftward drag pulls it open just the same. Dragging back closes it again, until it locks
 * (see dragProgress).
 */
export function tearProgress(dx: number, dir: 1 | -1, length: number): number {
  if (length <= 0) return 0;
  return Math.min(1, Math.max(0, (dir * dx) / length));
}

/** Past TEAR_DONE the tear is locked: forward only, and a release finishes it. */
export const tearLocked = (progress: number) => progress > TEAR_DONE;

/** The rip's next position: the pointer's (`next`), except that a locked tear never goes back. */
export const dragProgress = (prev: number, next: number) => (tearLocked(prev) ? Math.max(prev, next) : next);

/** On release: finish the tear, or let the rip spring shut. Exactly TEAR_DONE springs shut. */
export const tearSettles = (progress: number): 'complete' | 'back' => (tearLocked(progress) ? 'complete' : 'back');

/** Time to tear the rest: TEAR_RELEASE_MS after a locked release, the untorn share of TEAR_FINISH_MS otherwise (the button). */
export const finishDuration = (progress: number) =>
  progress >= 1 ? 0 : tearLocked(progress) ? TEAR_RELEASE_MS : Math.round(Math.max(0, 1 - progress) * TEAR_FINISH_MS);
export const backDuration = (progress: number) => (progress > 0 ? TEAR_BACK_MS : 0);
