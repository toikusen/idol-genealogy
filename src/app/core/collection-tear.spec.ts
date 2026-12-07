import {
  backDuration, dragProgress, finishDuration, inTearBand, TEAR_DONE, tearIntent, tearLocked, tearProgress, tearSettles,
} from './collection-tear';

describe('collection tear', () => {
  it('starts tearing past 6 px sideways, either way, more across than down', () => {
    expect(tearIntent(6, 0)).toBeNull();
    expect(tearIntent(3, 5)).toBeNull();
    expect(tearIntent(7, 0)).toBe('tear');
    expect(tearIntent(-7, 0)).toBe('tear');
    expect(tearIntent(10, 9)).toBe('tear');
    expect(tearIntent(10, 10)).toBe('scroll');
    expect(tearIntent(2, 12)).toBe('scroll');
  });

  it('takes a press anywhere from the top edge to a little below the tear line', () => {
    // 250 px pack, tear line 73 px down: the band reaches 73 + max(32, 35) = 108 px.
    expect(inTearBand(0, 73, 250)).toBeTrue();
    expect(inTearBand(73, 73, 250)).toBeTrue();
    expect(inTearBand(108, 73, 250)).toBeTrue();
    expect(inTearBand(109, 73, 250)).toBeFalse();
    expect(inTearBand(-1, 73, 250)).toBeFalse();
    // A small pack still gets 32 px below the line.
    expect(inTearBand(30 + 32, 30, 100)).toBeTrue();
  });

  it('follows the drag both ways in the direction it started, within 0..1', () => {
    expect(tearProgress(100, 1, 200)).toBe(0.5);
    expect(tearProgress(40, 1, 200)).toBe(0.2);
    expect(tearProgress(-80, 1, 200)).toBe(0);
    expect(tearProgress(-100, -1, 200)).toBe(0.5);
    expect(tearProgress(900, 1, 200)).toBe(1);
    expect(tearProgress(50, 1, 0)).toBe(0);
  });

  it('springs back at or below 50 %, finishes past it', () => {
    expect(TEAR_DONE).toBe(0.5);
    expect(tearSettles(0.5)).toBe('back');
    expect(tearSettles(0.49)).toBe('back');
    expect(tearSettles(0)).toBe('back');
    expect(tearSettles(0.501)).toBe('complete');
    expect(tearSettles(1)).toBe('complete');
  });

  it('locks past 50 %: dragging back no longer closes the rip', () => {
    expect(tearLocked(0.5)).toBeFalse();
    expect(tearLocked(0.51)).toBeTrue();
    // Not locked yet: follows the pointer both ways, even across the threshold.
    expect(dragProgress(0.5, 0.2)).toBe(0.2);
    expect(dragProgress(0.4, 0.7)).toBe(0.7);
    // Locked: forward only.
    expect(dragProgress(0.7, 0.2)).toBe(0.7);
    expect(dragProgress(0.7, 0)).toBe(0.7);
    expect(dragProgress(0.7, 0.9)).toBe(0.9);
    expect(tearSettles(dragProgress(0.51, 0.1))).toBe('complete');
  });

  it('springs shut in 300 ms, finishes a locked release in 160 ms, the button in the untorn share of 220 ms', () => {
    expect(backDuration(0.5)).toBe(300);
    expect(backDuration(0.05)).toBe(300);
    expect(backDuration(0)).toBe(0);
    expect(finishDuration(0.51)).toBe(160);
    expect(finishDuration(0.99)).toBe(160);
    expect(finishDuration(1)).toBe(0);
    expect(finishDuration(0)).toBe(220);
    expect(finishDuration(0.25)).toBe(165);
  });
});
