import {
  cardPath,
  buildCatalog, CandidateRow, CardRow, cardsFromFallback, cardsFromRpc, DisbandedRow, findPackGroup, isCardId, MIN_DISBANDED_PACK,
  groupColorMap, inGroup, OverseasRow, overseasGroups, packPool, taipeiToday,
} from './collection-catalog';
import { drawPack } from './collection-draw';
import { siteUrl } from './public-url.utils';
import { createRng } from './sukigao-engine';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const G1 = uuid(901);
const G2 = uuid(902);

const row = (n: number, over: Partial<CardRow> = {}): CardRow => ({
  id: uuid(n), name: `Member ${n}`, name_roman: null, photo_url: `https://x/storage/v1/object/public/member-photos/ig/${n}.jpg`,
  color: '#dc6390', color_name: '梅粉', group_ids: [G1], group_names: ['Alpha'], is_current: true,
  card_status: 'active', share_eligible: true, ...over,
});

describe('collection catalogue', () => {
  it('pools current, active cards with a photo, once each', () => {
    const catalog = buildCatalog(cardsFromRpc([
      row(1),
      row(2, { is_current: false, group_ids: [], group_names: [] }),
      row(3, { photo_url: null }),
      row(4, { card_status: 'disabled' }),
      row(1),
    ]), 'rpc');
    expect(catalog.pool).toEqual([uuid(1)]);
    expect(catalog.cards.size).toBe(4);
  });

  it('包含畢業 (IDOL-046): allPool adds non-current cards with a photo; group packs stay current', () => {
    const catalog = buildCatalog(cardsFromRpc([
      row(1),
      row(2, { is_current: false, group_ids: [], group_names: [] }),
      row(3, { is_current: false, group_ids: [], group_names: [], photo_url: null }),
      row(4, { is_current: false, group_ids: [], group_names: [], card_status: 'disabled' }),
    ]), 'rpc');
    expect(catalog.pool).toEqual([uuid(1)]);
    expect(catalog.allPool).toEqual([uuid(1), uuid(2)]);
    expect(packPool(catalog, null)).toEqual([uuid(1)]);
    expect(packPool(catalog, null, 'current')).toEqual([uuid(1)]);
    expect(packPool(catalog, null, 'all')).toEqual([uuid(1), uuid(2)]);
    expect(packPool(catalog, G1, 'all')).toEqual([uuid(1)]);
  });

  it('fallback keeps a former member\'s last group as formerGroup, never as a current group', () => {
    const [current, former] = cardsFromFallback([
      { id: uuid(1), name: 'A', name_roman: null, photo_url: 'p', color: null, group_names: ['Alpha'], is_current: true },
      { id: uuid(2), name: 'B', name_roman: null, photo_url: 'p', color: null, group_names: [' Beta '], is_current: false },
    ], new Map([['Alpha', G1], ['Beta', G2]]), new Map());
    expect(current.formerGroup).toBeNull();
    expect(former.groups).toEqual([]);
    expect(former.formerGroup).toBe('Beta');
  });

  it('keeps the RPC group order, so the primary group stays first (IDOL-399)', () => {
    // 時空Astria is the main group, 木苺FRUCTOSE a support stint; a name sort would put 木苺 first.
    const [fallback] = cardsFromFallback([
      { id: uuid(1), name: 'A', name_roman: null, photo_url: 'p', color: null, group_names: ['時空Astria', '木苺FRUCTOSE'], is_current: true },
    ], new Map([['時空Astria', G1], ['木苺FRUCTOSE', G2]]), new Map());
    expect(fallback.groups.map(g => g.name)).toEqual(['時空Astria', '木苺FRUCTOSE']);
    const [rpc] = cardsFromRpc([row(2, { group_ids: [G2, G1], group_names: ['Zeta', 'Alpha'] })]);
    expect(rpc.groups.map(g => g.id)).toEqual([G2, G1]);
  });

  it('RPC (migration 123) gives a graduated card its last group; a current card never has one (IDOL-049)', () => {
    const [current, graduated, disbanded, unknown, on122] = cardsFromRpc([
      row(1, { former_group: 'Stale' }),
      row(2, { is_current: false, group_ids: [], group_names: [], former_group: ' Beta ' }),
      // The group disbanded: the RPC no longer counts it as current, so the member reads as graduated.
      row(3, { is_current: false, group_ids: [], group_names: [], former_group: 'Disbanded' }),
      row(4, { is_current: false, group_ids: [], group_names: [], former_group: null }),
      row(5, { is_current: false, group_ids: [], group_names: [] }),
    ]);
    expect(current.formerGroup).toBeNull();
    expect(graduated.formerGroup).toBe('Beta');
    expect([disbanded.isCurrent, disbanded.groups, disbanded.formerGroup]).toEqual([false, [], 'Disbanded']);
    expect(unknown.formerGroup).toBeNull();
    expect(on122.formerGroup).toBeNull();
  });

  it('overseas (IDOL-049 R1): still active overseas only, latest joined; Taiwan-current members never carry it', () => {
    const o = (member: number, over: Partial<OverseasRow>): OverseasRow => ({
      member_id: uuid(member), external_group_name: 'Ext', status: 'active', left_at: null, joined_at: '2024-01-01', is_approved: true, ...over,
    });
    const map = overseasGroups([
      o(1, { external_group_name: ' Old ', joined_at: '2020-01-01' }), o(1, { external_group_name: 'New ', joined_at: '2025-01-01' }),
      o(2, { status: 'graduated', left_at: '2023-01-01' }),
      o(3, { left_at: '2026-12-08' }),             // left yesterday
      o(4, { left_at: '2026-12-09T05:00:00+08' }), // leaves today: still active, as in 108
      o(5, { is_approved: false }),
      o(6, { external_group_name: '  ' }),
      o(7, { status: 'hiatus' }),
    ], '2026-12-09');
    expect([...map]).toEqual([[uuid(1), 'New'], [uuid(4), 'Ext']]);
    expect(taipeiToday(new Date('2026-12-09T16:30:00Z'))).toBe('2026-12-10');

    const [abroad, home, graduated] = cardsFromFallback([
      { id: uuid(1), name: 'A', name_roman: null, photo_url: 'p', color: null, group_names: ['New'], is_current: false },
      { id: uuid(4), name: 'B', name_roman: null, photo_url: 'p', color: null, group_names: ['Alpha'], is_current: true },
      { id: uuid(2), name: 'C', name_roman: null, photo_url: 'p', color: null, group_names: ['Ext'], is_current: false },
    ], new Map([['Alpha', G1]]), new Map(), map);
    expect([abroad.isCurrent, abroad.overseasGroup]).toEqual([false, 'New']);
    expect(home.overseasGroup).toBeNull();
    expect(graduated.overseasGroup).toBeNull();

    const [rpcAbroad, rpcCurrent] = cardsFromRpc([
      row(8, { is_current: false, group_ids: [], group_names: [], former_group: 'Ext', overseas_group: ' Ext ' }),
      row(9, { overseas_group: 'Ext' }),
    ]);
    expect(rpcAbroad.overseasGroup).toBe('Ext');
    expect(rpcCurrent.overseasGroup).toBeNull();
    // Display only: the pool rule does not move.
    expect(buildCatalog([rpcAbroad], 'rpc').pool).toEqual([]);
  });

  it('counts a member once per group even if the RPC repeats the group', () => {
    const catalog = buildCatalog(cardsFromRpc([row(1, { group_ids: [G1, G1], group_names: ['Alpha', 'Alpha'] }), row(2)]), 'rpc');
    expect(catalog.cards.get(uuid(1))!.groups.length).toBe(1);
    expect(catalog.groups.find(g => g.id === G1)!.cardIds).toEqual([uuid(1), uuid(2)]);
  });

  it('a disabled card keeps its name but loses its photo and its share rights', () => {
    const card = cardsFromRpc([row(4, { card_status: 'disabled' })])[0];
    expect(card.name).toBe('Member 4');
    expect(card.photo).toBeNull();
    expect(card.active).toBeFalse();
    expect(card.shareEligible).toBeFalse();
  });

  it('a disabled card is never drawn, however many packs are opened', () => {
    const catalog = buildCatalog(cardsFromRpc([row(1), row(2), row(3, { card_status: 'disabled' })]), 'rpc');
    const rng = createRng(7);
    for (let i = 0; i < 2000; i++) expect(drawPack(packPool(catalog, null), 5, rng)).not.toContain(uuid(3));
  });

  it('builds group pools in name order, a member in two groups counted in both', () => {
    const catalog = buildCatalog(cardsFromRpc([
      row(1, { group_ids: [G2], group_names: ['Zeta'] }),
      row(2, { group_ids: [G1, G2], group_names: ['Alpha', 'Zeta'] }),
    ]), 'rpc');
    expect(catalog.groups.map(g => g.name)).toEqual(['Alpha', 'Zeta']);
    expect(packPool(catalog, G2)).toEqual([uuid(1), uuid(2)]);
    expect(packPool(catalog, G1)).toEqual([uuid(2)]);
    // ALL IDOLS still has the double member once.
    expect(packPool(catalog, null)).toEqual([uuid(1), uuid(2)]);
  });

  it('an unknown group has an empty pool, and an empty pool opens nothing', () => {
    const catalog = buildCatalog(cardsFromRpc([row(1)]), 'rpc');
    expect(packPool(catalog, uuid(999))).toEqual([]);
    expect(drawPack(packPool(catalog, uuid(999)), 5)).toEqual([]);
  });

  it('drops rows with malformed ids and test records', () => {
    const cards = cardsFromRpc([row(1, { id: 'not-a-uuid' }), row(2, { name: '測試帳號' }), row(3)]);
    expect(cards.map(c => c.id)).toEqual([uuid(3)]);
  });

  it('normalises messy colours and blank colour names', () => {
    const [a, b] = cardsFromRpc([row(1, { color: 'purple ', color_name: '  ' }), row(2, { color: 'not a colour' })]);
    expect(a.color).toBe('#8e44ad');
    expect(a.colorName).toBeNull();
    expect(b.color).toBeNull();
  });

  it('falls back to the 顏控9選 candidates before migration 122: group ids by name, everything active', () => {
    const rows: CandidateRow[] = [
      { id: uuid(1), name: 'A', name_roman: null, photo_url: 'p', color: '#000000', group_names: ['Zeta', 'Alpha', 'External'], is_current: true },
      { id: uuid(2), name: 'B', name_roman: null, photo_url: 'p', color: null, group_names: ['Alpha'], is_current: false },
    ];
    const cards = cardsFromFallback(rows, new Map([['Alpha', G1], ['Zeta', G2]]), new Map([[uuid(1), '黑']]));
    // RPC order kept: the primary group comes first (IDOL-399).
    expect(cards[0].groups).toEqual([{ id: G2, name: 'Zeta' }, { id: G1, name: 'Alpha' }]);
    expect(cards[0].colorName).toBe('黑');
    expect(cards[0].active).toBeTrue();
    // A former member's "last group" is not a current group.
    expect(cards[1].groups).toEqual([]);
    expect(buildCatalog(cards, 'fallback').pool).toEqual([uuid(1)]);
  });

  it('recognises card ids', () => {
    expect(isCardId(uuid(1))).toBeTrue();
    expect(isCardId('../etc')).toBeFalse();
    expect(isCardId(42)).toBeFalse();
  });
});

describe('disbanded group packs (IDOL-050)', () => {
  const D1 = uuid(951);
  const D2 = uuid(952);
  const TODAY = '2026-12-09';
  const gone = (n: number, group: string, name: string, disbanded_at: string | null = '2024-01-01', over: Partial<DisbandedRow> = {}): DisbandedRow =>
    ({ member_id: uuid(n), group_id: group, is_approved: true, groups: { name, disbanded_at }, ...over });
  const former = (n: number, over: Partial<CardRow> = {}) =>
    row(n, { is_current: false, group_ids: [], group_names: [], former_group: 'Omega', ...over });
  const five = [1, 2, 3, 4, 5];

  it('is a whole pack: the threshold is the pack size', () => {
    expect(MIN_DISBANDED_PACK).toBe(5);
  });

  it('pools everyone who was ever in the group, current elsewhere or graduated, in name order', () => {
    const cards = cardsFromRpc([row(1), ...[2, 3, 4, 5, 6].map(n => former(n))]);
    const rows = [
      ...[1, 2, 3, 4, 5].map(n => gone(n, D2, 'Omega')),
      gone(5, D2, 'Omega'),
      ...[2, 3, 4, 5, 6].map(n => gone(n, D1, 'Delta')),
    ];
    const catalog = buildCatalog(cards, 'rpc', rows, TODAY);
    expect(catalog.disbanded.map(g => g.name)).toEqual(['Delta', 'Omega']);
    expect(packPool(catalog, D2)).toEqual(five.map(uuid));
    expect(findPackGroup(catalog, D2)?.disbanded).toBeTrue();
    expect(findPackGroup(catalog, G1)?.disbanded).toBeFalse();
    // Not a current group: the goals never see it.
    expect(catalog.groups.map(g => g.id)).toEqual([G1]);
  });

  it('leaves out groups that cannot fill a pack, cards without a photo or taken down, and unapproved rows', () => {
    const cards = cardsFromRpc([
      ...[1, 2, 3, 4].map(n => former(n)),
      former(5, { photo_url: null }),
      former(6, { card_status: 'disabled' }),
      former(7),
    ]);
    const rows = [...[1, 2, 3, 4, 5, 6].map(n => gone(n, D1, 'Delta')), gone(7, D1, 'Delta', '2024-01-01', { is_approved: false })];
    expect(buildCatalog(cards, 'rpc', rows, TODAY).disbanded).toEqual([]);
  });

  it('a group is not disbanded until its disbanded_at day in Taipei', () => {
    const cards = cardsFromRpc(five.map(n => former(n)));
    expect(buildCatalog(cards, 'rpc', five.map(n => gone(n, D1, 'Delta', '2026-12-10')), TODAY).disbanded).toEqual([]);
    expect(buildCatalog(cards, 'rpc', five.map(n => gone(n, D1, 'Delta', '2026-12-09T00:00:00+08:00')), TODAY).disbanded.length).toBe(1);
    expect(buildCatalog(cards, 'rpc', five.map(n => gone(n, D1, 'Delta', null)), TODAY).disbanded).toEqual([]);
  });
});

describe('cardPath (IDOL-042)', () => {
  it('builds the link that opens one card in the book', () => {
    const id = '00000000-0000-4000-8000-000000000007';
    expect(siteUrl(cardPath(id))).toBe(`https://idolmaps.com/collection?card=${id}`);
  });
});

describe('per-group colours (migration 128)', () => {
  const [card] = cardsFromRpc([row(1, { group_ids: [G1, G2], group_names: ['Alpha', 'Beta'] })]);
  const colors = groupColorMap([
    { member_id: uuid(1), group_id: G2, color: '#33AA55 ', color_name: ' 緑 ' },
    { member_id: uuid(1), group_id: G1, color: 'not a colour', color_name: '壞' },
  ]);

  it("the group's colour wins in that group's pack", () => {
    expect(inGroup(card, G2, colors)).toEqual(jasmine.objectContaining({ id: uuid(1), color: '#33aa55', colorName: '緑' }));
  });

  it('falls back to members.color with no exception, an unusable one, or no group (ALL IDOLS)', () => {
    expect(inGroup(card, G1, colors)).toBe(card);
    expect(inGroup(card, uuid(903), colors)).toBe(card);
    expect(inGroup(card, null, colors)).toBe(card);
    expect(inGroup(card, G2, undefined)).toBe(card);
    expect(card.color).toBe('#dc6390');
  });

  it('an exception without a colour name keeps the primary colour name', () => {
    const only = groupColorMap([{ member_id: uuid(1), group_id: G2, color: '#000000', color_name: null }]);
    expect(inGroup(card, G2, only)).toEqual(jasmine.objectContaining({ color: '#000000', colorName: '梅粉' }));
  });

  it('never changes the catalogue card, so the book and share image keep members.color', () => {
    inGroup(card, G2, colors);
    expect(card.color).toBe('#dc6390');
    expect(card.colorName).toBe('梅粉');
  });
});
