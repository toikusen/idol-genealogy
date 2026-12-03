/**
 * Tearing the pack open by hand: the pure part of the gesture.
 *
 * Progress runs 0 → 1 along the tear line, from the notch to the far edge.
 * It only grows (a tear can't close), a release short of TEAR_DONE keeps the
 * rip where it is, and the next drag carries on from the rip's end.
 */

/** Horizontal travel before a press on the tear line counts as tearing. */
export const TEAR_START_PX = 6;
/** Let go at or past this share and the rest of the line tears by itself. */
export const TEAR_DONE = 0.6;
/** Time to tear the whole line when it finishes by itself; a part-torn line takes its share. */
export const TEAR_FINISH_MS = 220;

/**
 * What a moving press means, once it has moved far enough to tell:
 * rightwards and more across than down tears; anything else belongs to scrolling.
 */
export function tearIntent(dx: number, dy: number): 'tear' | 'scroll' | null {
  if (Math.max(Math.abs(dx), Math.abs(dy)) <= TEAR_START_PX) return null;
  return dx > TEAR_START_PX && Math.abs(dx) > Math.abs(dy) ? 'tear' : 'scroll';
}

/**
 * Progress while dragging: where this drag started (`from`) plus its horizontal
 * travel over the tear line's length, never behind the farthest point reached.
 */
export function tearProgress(from: number, dx: number, length: number, farthest: number): number {
  const reach = length > 0 ? from + dx / length : from;
  return Math.min(1, Math.max(farthest, reach));
}

/** On release: finish the tear, or leave the rip open for the next drag. */
export const tearSettles = (progress: number): 'complete' | 'hold' => (progress >= TEAR_DONE ? 'complete' : 'hold');

export const finishDuration = (progress: number) => Math.round(Math.max(0, 1 - progress) * TEAR_FINISH_MS);
