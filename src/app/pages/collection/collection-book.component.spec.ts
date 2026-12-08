import { buildCatalog, cardsFromRpc, CardRow } from '../../core/collection-catalog';
import { bookCards, BookFilter, isMissing, linkedCard } from './collection-book.component';
import { shareFileName } from './collection-share.component';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const G1 = uuid(901);
const row = (n: number, name: string, over: Partial<CardRow> = {}): CardRow => ({
  id: uuid(n), name, name_roman: null, photo_url: 'https://x/p.jpg', color: null, color_name: null,
  group_ids: [G1], group_names: ['Alpha'], is_current: true, card_status: 'active', share_eligible: true, ...over,
});

const catalog = buildCatalog(cardsFromRpc([
  row(1, 'Bea'),
  row(2, 'Ann'),
  row(3, 'Cid', { group_ids: [], group_names: [] }),
  row(4, 'Dee', { is_current: false, group_ids: [], group_names: [], former_group: 'Delta' }), // graduated (or Delta disbanded)
  row(5, 'Eve', { card_status: 'disabled' }),                            // taken down
]), 'rpc');
const at = (d: string) => ({ firstCollectedAt: d });
const entries = { [uuid(1)]: at('2026-12-01'), [uuid(4)]: at('2026-12-03'), [uuid(5)]: at('2026-12-02') };
const filter = (over: Partial<BookFilter> = {}): BookFilter => ({ query: '', groupId: '', show: 'all', sort: 'name', ...over });
const names = (f: BookFilter) => bookCards(catalog, entries, f).map(c => c.name);

describe('bookCards', () => {
  it('lists the current pool plus collected cards that left it, by name', () => {
    expect(names(filter())).toEqual(['Ann', 'Bea', 'Cid', 'Dee', 'Eve']);
  });

  it('never lists a card that left the pool as missing', () => {
    expect(names(filter({ show: 'missing' }))).toEqual(['Ann', 'Cid']);
    expect(names(filter({ show: 'owned' }))).toEqual(['Bea', 'Dee', 'Eve']);
  });

  it('sorts by date collected, newest first, then the rest by name', () => {
    expect(names(filter({ sort: 'date' }))).toEqual(['Dee', 'Eve', 'Bea', 'Ann', 'Cid']);
  });

  it('filters by group and searches names and group names', () => {
    expect(names(filter({ groupId: G1 }))).toEqual(['Ann', 'Bea', 'Eve']);
    expect(names(filter({ query: 'alp' }))).toEqual(['Ann', 'Bea', 'Eve']);
    expect(names(filter({ query: 'cid' }))).toEqual(['Cid']);
    // A graduated card is found by its last group too, as its face prints it (IDOL-049).
    expect(names(filter({ query: 'delt' }))).toEqual(['Dee']);
  });
});

describe('linkedCard (IDOL-042)', () => {
  it('opens the card a shared link names, and nothing for an unknown or malformed id', () => {
    expect(linkedCard(catalog, uuid(2))?.name).toBe('Ann');
    expect(linkedCard(catalog, uuid(99))).toBeNull();
    expect(linkedCard(catalog, 'not-a-card')).toBeNull();
    expect(linkedCard(catalog, null)).toBeNull();
  });
});

describe('shareFileName (IDOL-042)', () => {
  it('names a card image after the card; packs and groups after the kind', () => {
    const [ann] = bookCards(catalog, {}, filter());
    expect(shareFileName('card', 'story', [ann])).toBe(`idolmaps-card-${uuid(2)}-story.png`);
    expect(shareFileName('pack', 'x', [ann])).toBe('idolmaps-pack-x.png');
  });
});

describe('isMissing (IDOL-042)', () => {
  it('only a pool card not collected yet is missing, as in bookCards', () => {
    expect(isMissing(catalog, entries, uuid(2))).toBeTrue();   // Ann: pool, not collected
    expect(isMissing(catalog, entries, uuid(1))).toBeFalse();  // Bea: collected
    expect(isMissing(catalog, {}, uuid(4))).toBeFalse();       // Dee: graduated, not collected
  });
});
