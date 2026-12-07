import { FunnelEvent, PackFunnel } from './collection-funnel';

describe('PackFunnel (IDOL-031)', () => {
  const setup = () => {
    const sent: [FunnelEvent, unknown][] = [];
    return { sent, funnel: new PackFunnel((e, p) => sent.push([e, p])) };
  };

  it('sends nothing before a pack is drawn', () => {
    const { sent, funnel } = setup();
    expect(funnel.track('pack_tear_start')).toBeFalse();
    expect(sent).toEqual([]);
  });

  it('sends each event once per pack, however often the step repeats', () => {
    const { sent, funnel } = setup();
    funnel.start('d1');
    for (let i = 0; i < 3; i++) {
      funnel.track('pack_tear_start', { method: 'drag' });
      funnel.track('pack_torn', { method: 'drag' });
      funnel.track('pack_all_revealed', { size: 5, method: 'one_by_one' });
      funnel.track('pack_next_click', { destination: 'collection' });
    }
    // The same pack started again (a re-render, a second listener) is still the same pack.
    funnel.start('d1');
    funnel.track('pack_torn', { method: 'button' });
    expect(sent.map(([e]) => e)).toEqual(['pack_tear_start', 'pack_torn', 'pack_all_revealed', 'pack_next_click']);
    expect(sent[0][1]).toEqual({ method: 'drag' });
  });

  it('counts the next pack afresh', () => {
    const { sent, funnel } = setup();
    funnel.start('d1');
    funnel.track('pack_torn');
    funnel.start('d2');
    expect(funnel.has('pack_torn')).toBeFalse();
    funnel.track('pack_torn');
    expect(sent.length).toBe(2);
  });
});
