import {
  advance, allRevealed, closeFlow, IDLE_FLOW, OpenFlowState, revealAll, revealCard, showResults, startOpening,
} from './collection-open-flow';

const PACK = ['a', 'b', 'c', 'd', 'e'];
const toReveal = () => advance(advance(startOpening(IDLE_FLOW, PACK)));

describe('collection open flow', () => {
  it('walks idle → preparing → opening → reveal → results', () => {
    let s = startOpening(IDLE_FLOW, PACK);
    expect(s.phase).toBe('preparing');
    s = advance(s);
    expect(s.phase).toBe('opening');
    s = advance(s);
    expect(s.phase).toBe('reveal');
    expect(advance(s)).toBe(s);
    s = showResults(revealAll(s));
    expect(s.phase).toBe('results');
    expect(closeFlow(s)).toBe(IDLE_FLOW);
  });

  it('ignores a second start while a pack is open', () => {
    for (const busy of [startOpening(IDLE_FLOW, PACK), advance(startOpening(IDLE_FLOW, PACK)), toReveal()]) {
      expect(startOpening(busy, ['x', 'y'])).toBe(busy);
      expect(closeFlow(busy)).toBe(busy);
    }
  });

  it('does not start with an empty pack', () => {
    expect(startOpening(IDLE_FLOW, [])).toBe(IDLE_FLOW);
  });

  it('keeps the drawn cards whatever path reaches the results', () => {
    const paths: ((s: OpenFlowState) => OpenFlowState)[] = [
      s => showResults(s),                                  // skip before the tear
      s => showResults(advance(s)),                         // skip mid-opening
      s => showResults(revealCard(advance(advance(s)), 2)), // skip after one reveal
      s => showResults(revealAll(advance(advance(s)))),     // reveal all
    ];
    for (const path of paths) {
      const end = path(startOpening(IDLE_FLOW, PACK));
      expect(end.phase).toBe('results');
      expect(end.cards).toEqual(PACK);
      expect(end.revealed).toEqual([true, true, true, true, true]);
    }
  });

  it('reveals cards one at a time, only while revealing', () => {
    const opening = advance(startOpening(IDLE_FLOW, PACK));
    expect(revealCard(opening, 0)).toBe(opening);
    let s = toReveal();
    s = revealCard(s, 3);
    expect(s.revealed).toEqual([false, false, false, true, false]);
    expect(revealCard(s, 3)).toBe(s);
    expect(revealCard(s, 9)).toBe(s);
    expect(allRevealed(s)).toBeFalse();
    expect(allRevealed(revealAll(s))).toBeTrue();
  });

  it('can open another pack straight from the results', () => {
    const next = startOpening(showResults(toReveal()), ['x']);
    expect(next.phase).toBe('preparing');
    expect(next.cards).toEqual(['x']);
    expect(next.revealed).toEqual([false]);
  });
});
