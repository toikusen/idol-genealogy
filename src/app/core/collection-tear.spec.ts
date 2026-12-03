import {
  backDuration, finishDuration, inTearBand, TEAR_DONE, tearIntent, tearProgress, tearSettles,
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

  it('finishes from 60 %, springs back below it', () => {
    expect(tearSettles(TEAR_DONE)).toBe('complete');
    expect(tearSettles(0.59)).toBe('back');
    expect(tearSettles(0)).toBe('back');
    expect(tearSettles(1)).toBe('complete');
  });

  it('takes the remaining share of 220 ms to finish, the torn share of 200 ms to spring back', () => {
    expect(finishDuration(0)).toBe(220);
    expect(finishDuration(0.6)).toBe(88);
    expect(finishDuration(1)).toBe(0);
    expect(backDuration(0.5)).toBe(100);
    expect(backDuration(0)).toBe(0);
  });
});
