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
});
