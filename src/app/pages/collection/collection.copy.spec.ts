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
});
