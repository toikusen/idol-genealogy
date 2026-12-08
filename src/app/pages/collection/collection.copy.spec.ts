import { CollectionCard } from '../../core/collection-catalog';
import { COPY, groupLabel } from './collection.copy';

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
    expect(COPY.goalWhat('members', 25)).toBe('收集 25 位成員');
    expect(COPY.goalWhat('members', 'all')).toBe('收集到全部現役成員');
    expect(COPY.goalWhat('groups', 1)).toBe('集滿 1 個團體');
    expect(COPY.goalWhat('groups', 'all')).toBe('集滿全部團體');
    expect(COPY.goalRemaining('members', 28, '漸入佳境', 22)).toBe('目前 28 位，距「漸入佳境」還差 22 位');
    expect(COPY.goalRemaining('groups', 1, '五團集滿', 4)).toBe('目前 1 團，距「五團集滿」還差 4 團');
    expect(COPY.goalTier('members', 295, true)).toBe('全部 295 位');
    expect(COPY.goalTier('groups', 5, false)).toBe('5 團');
  });
});

describe('groupLabel (IDOL-046)', () => {
  const card = (over: Partial<CollectionCard>): CollectionCard => ({
    id: 'x', memberId: 'x', name: 'X', roman: null, groups: [], color: null, colorName: null,
    photo: null, isCurrent: true, active: true, shareEligible: true, ...over,
  });

  it('current groups, joined; SOLO only for a current solo member', () => {
    expect(groupLabel(card({ groups: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }))).toBe('A / B');
    expect(groupLabel(card({ groups: [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }] }), '、')).toBe('A、B');
    expect(groupLabel(card({}))).toBe('SOLO');
  });

  it('a member no longer current is never SOLO: last group and 已畢業, or 已畢業 alone', () => {
    expect(groupLabel(card({ isCurrent: false, formerGroup: 'Beta' }))).toBe('Beta・已畢業');
    expect(groupLabel(card({ isCurrent: false, formerGroup: null }))).toBe('已畢業');
    expect(groupLabel(card({ isCurrent: false }))).toBe('已畢業');
  });

  it('a member still active overseas reads 海外活動中, never 已畢業 (IDOL-049 R1)', () => {
    expect(groupLabel(card({ isCurrent: false, formerGroup: 'Ext', overseasGroup: 'Ext' }))).toBe('Ext・海外活動中');
    expect(groupLabel(card({ groups: [{ id: 'a', name: 'A' }], overseasGroup: 'Ext' }))).toBe('A');
  });
});
