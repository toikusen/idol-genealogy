import {
  advance, allRevealed, closeFlow, IDLE_FLOW, OpenFlowState, revealAll, revealCard, showResults, skipToReveal, startOpening,
} from './collection-open-flow';

const PACK = ['a', 'b', 'c', 'd', 'e'];
const toRevealFrom = (s: OpenFlowState) => advance(advance(advance(s)));
const toReveal = () => advance(advance(advance(startOpening(IDLE_FLOW, PACK))));

describe('collection open flow', () => {
  it('walks idle → preparing → sealed → opening → reveal → results', () => {
    let s = startOpening(IDLE_FLOW, PACK);
    expect(s.phase).toBe('preparing');
    s = advance(s);
    expect(s.phase).toBe('sealed');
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
    const preparing = startOpening(IDLE_FLOW, PACK);
    for (const busy of [preparing, advance(preparing), advance(advance(preparing)), toReveal()]) {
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
      s => showResults(advance(advance(s))),                // skip while sealed
      s => showResults(revealCard(toRevealFrom(s), 2)),     // skip after one reveal
      s => showResults(revealAll(toRevealFrom(s))),         // reveal all
      s => showResults(revealAll(skipToReveal(advance(s)))), // skip the pack, then reveal all
    ];
    for (const path of paths) {
      const end = path(startOpening(IDLE_FLOW, PACK));
      expect(end.phase).toBe('results');
      expect(end.cards).toEqual(PACK);
      expect(end.revealed).toEqual([true, true, true, true, true]);
    }
  });

  it('waits in sealed for the tear, and a skip goes to unturned card backs', () => {
    const sealed = advance(startOpening(IDLE_FLOW, PACK));
    expect(sealed.phase).toBe('sealed');
    expect(revealCard(sealed, 0)).toBe(sealed);
    expect(closeFlow(sealed)).toBe(sealed);
    for (const from of [startOpening(IDLE_FLOW, PACK), sealed, advance(sealed)]) {
      const backs = skipToReveal(from);
      expect(backs.phase).toBe('reveal');
      expect(backs.cards).toEqual(PACK);
      expect(backs.revealed).toEqual([false, false, false, false, false]);
    }
    const reveal = toReveal();
    expect(skipToReveal(reveal)).toBe(reveal);
    expect(skipToReveal(IDLE_FLOW)).toBe(IDLE_FLOW);
  });

  it('reveals cards one at a time, only while revealing', () => {
    const opening = advance(advance(startOpening(IDLE_FLOW, PACK)));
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
