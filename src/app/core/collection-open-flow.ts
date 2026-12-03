/**
 * Pack-opening flow for idolmaps COLLECTION: a pure state machine.
 *
 *   idle → preparing → sealed → opening → reveal → results
 *
 * `sealed` waits for the player to tear the pack; nothing moves on by itself.
 * The cards are fixed by `startOpening` and never change afterwards: the
 * animation layer only reads this state and asks for the next transition, so
 * skipping, fast mode or a cancelled animation can't alter what was drawn.
 */

export type OpenPhase = 'idle' | 'preparing' | 'sealed' | 'opening' | 'reveal' | 'results';

export interface OpenFlowState {
  phase: OpenPhase;
  /** Drawn card ids, in pack order. Set once per opening. */
  cards: readonly string[];
  /** Which of `cards` are face up. */
  revealed: readonly boolean[];
}

export const IDLE_FLOW: OpenFlowState = { phase: 'idle', cards: [], revealed: [] };

const isPack = (phase: OpenPhase) => phase === 'preparing' || phase === 'sealed' || phase === 'opening';
const isBusy = (phase: OpenPhase) => isPack(phase) || phase === 'reveal';

/** Starts an opening with an already-drawn pack. Ignored mid-flow (double taps) and for an empty pack. */
export function startOpening(state: OpenFlowState, cards: readonly string[]): OpenFlowState {
  if (isBusy(state.phase) || cards.length === 0) return state;
  return { phase: 'preparing', cards: [...cards], revealed: cards.map(() => false) };
}

const NEXT: Partial<Record<OpenPhase, OpenPhase>> = { preparing: 'sealed', sealed: 'opening', opening: 'reveal' };

/** preparing → sealed → opening → reveal. Any other phase is left alone. */
export function advance(state: OpenFlowState): OpenFlowState {
  const phase = NEXT[state.phase];
  return phase ? { ...state, phase } : state;
}

/** Skip the pack (button, quick open): straight to the card backs, none of them turned. */
export function skipToReveal(state: OpenFlowState): OpenFlowState {
  return isPack(state.phase) ? { ...state, phase: 'reveal' } : state;
}

/** Turns one card face up. Only valid while revealing. */
export function revealCard(state: OpenFlowState, index: number): OpenFlowState {
  if (state.phase !== 'reveal' || index < 0 || index >= state.cards.length || state.revealed[index]) return state;
  return { ...state, revealed: state.revealed.map((up, i) => up || i === index) };
}

export function revealAll(state: OpenFlowState): OpenFlowState {
  if (state.phase !== 'reveal') return state;
  return { ...state, revealed: state.cards.map(() => true) };
}

export const allRevealed = (state: OpenFlowState) => state.cards.length > 0 && state.revealed.every(Boolean);

/** Jumps to the results with every card face up: the skip button, and the normal end of the reveal. */
export function showResults(state: OpenFlowState): OpenFlowState {
  if (!isBusy(state.phase)) return state;
  return { ...state, phase: 'results', revealed: state.cards.map(() => true) };
}

export function closeFlow(state: OpenFlowState): OpenFlowState {
  return isBusy(state.phase) ? state : IDLE_FLOW;
}
