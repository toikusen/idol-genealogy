import { COPY } from './collection.copy';

/** Every string COPY can produce, functions called with sample arguments. */
const strings = (value: unknown): string[] => {
  if (typeof value === 'string') return [value];
  if (typeof value === 'function') return [String((value as (...a: unknown[]) => unknown)(2, 3))];
  if (value && typeof value === 'object') return Object.values(value).flatMap(strings);
  return [];
};

describe('COLLECTION copy', () => {
  it('is Chinese only: no hiragana or katakana in the interface copy (the pack tagline is artwork, not here)', () => {
    // The katakana middle dot (U+30FB) is ordinary Chinese punctuation, so it is allowed.
    const kana = /[ぁ-ヺー-ヿ]/;
    expect(strings(COPY).filter(s => kana.test(s))).toEqual([]);
  });

  it('keeps #idolmaps in the default share text', () => {
    expect(COPY.shareTags).toContain('#idolmaps');
  });

  it('IDOL-033: no English slogan or haul eyebrow, results line reads plainly', () => {
    expect('eyebrow' in COPY).toBeFalse();
    expect('packHaul' in COPY).toBeFalse();
    expect(COPY.headline).toBe('開一包，看看今天遇到誰。');
    expect(COPY.allRevealedTitle(5)).toBe('這包抽到這 5 位');
    expect(COPY.emptyBook).toBe('還沒有卡，先去開一包。');
    expect(COPY.shareDefault(true)).toBe('在 idolmaps 開了一包卡，抽到這幾位');
  });

  it('IDOL-033: no arrows on the /gacha buttons and links', () => {
    expect(COPY.viewBook).not.toContain('→');
    expect(COPY.missingIdolLink).not.toContain('→');
  });

  it('IDOL-040: goal lines name the goal and the tier', () => {
    expect(COPY.goalReached('members', 25)).toBe('目標達成：收集 25 位成員');
    expect(COPY.goalReached('members', 'all')).toBe('目標達成：收集到全部現役成員');
    expect(COPY.goalReached('groups', 1)).toBe('目標達成：集滿 1 個團體');
    expect(COPY.goalReached('groups', 'all')).toBe('目標達成：集滿全部團體');
    expect(COPY.goalTier('members', 295, true)).toBe('全部 295 位');
    expect(COPY.goalTier('groups', 5, false)).toBe('5 團');
  });
});
