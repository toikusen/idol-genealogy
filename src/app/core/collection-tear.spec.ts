import { finishDuration, TEAR_DONE, tearIntent, tearProgress, tearSettles } from './collection-tear';

describe('collection tear', () => {
  it('starts tearing only past 6 px to the right, more across than down', () => {
    expect(tearIntent(6, 0)).toBeNull();
    expect(tearIntent(3, 5)).toBeNull();
    expect(tearIntent(7, 0)).toBe('tear');
    expect(tearIntent(10, 9)).toBe('tear');
    expect(tearIntent(10, 10)).toBe('scroll');
    expect(tearIntent(2, 12)).toBe('scroll');
    expect(tearIntent(-12, 0)).toBe('scroll');
  });

  it('follows the drag along the line and never goes back', () => {
    expect(tearProgress(0, 100, 200, 0)).toBe(0.5);
    // Dragging back left keeps the farthest point.
    expect(tearProgress(0, 40, 200, 0.5)).toBe(0.5);
    expect(tearProgress(0, -80, 200, 0)).toBe(0);
    expect(tearProgress(0, 900, 200, 0)).toBe(1);
  });

  it('carries on from the rip on the next drag', () => {
    const first = tearProgress(0, 80, 200, 0);
    expect(tearSettles(first)).toBe('hold');
    const second = tearProgress(first, 60, 200, first);
    expect(second).toBeCloseTo(0.7);
    expect(tearSettles(second)).toBe('complete');
  });

  it('finishes from 60 %, holds below it', () => {
    expect(tearSettles(TEAR_DONE)).toBe('complete');
    expect(tearSettles(0.59)).toBe('hold');
    expect(tearSettles(1)).toBe('complete');
  });

  it('takes the remaining share of 220 ms to finish', () => {
    expect(finishDuration(0)).toBe(220);
    expect(finishDuration(0.6)).toBe(88);
    expect(finishDuration(1)).toBe(0);
  });
});
