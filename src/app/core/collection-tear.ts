/**
 * Tearing the pack open by hand: the pure part of the gesture.
 *
 * Progress runs 0 → 1 along the tear line, from the notch to the far edge.
 * A drag that starts anywhere in the seal band and moves sideways tears; the
 * rip follows the pointer both ways while held. Let go short of TEAR_DONE and
 * it springs shut; at or past it the rest tears by itself. A tap never tears.
 */

/** Horizontal travel before a press in the seal band counts as tearing. */
export const TEAR_START_PX = 6;
/** Let go at or past this share and the rest of the line tears by itself. */
export const TEAR_DONE = 0.6;
/** Time to tear the whole line when it finishes by itself; a part-torn line takes its share. */
export const TEAR_FINISH_MS = 220;
/** Time for a whole-line rip to spring shut; a shorter rip takes its share. */
export const TEAR_BACK_MS = 200;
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
 * edge; a leftward drag pulls it open just the same. Dragging back closes it again.
 */
export function tearProgress(dx: number, dir: 1 | -1, length: number): number {
  if (length <= 0) return 0;
  return Math.min(1, Math.max(0, (dir * dx) / length));
}

/** On release: finish the tear, or let the rip spring shut. */
export const tearSettles = (progress: number): 'complete' | 'back' => (progress >= TEAR_DONE ? 'complete' : 'back');

export const finishDuration = (progress: number) => Math.round(Math.max(0, 1 - progress) * TEAR_FINISH_MS);
export const backDuration = (progress: number) => Math.round(Math.min(1, Math.max(0, progress)) * TEAR_BACK_MS);
