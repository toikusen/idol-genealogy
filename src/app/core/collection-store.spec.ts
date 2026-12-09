import { applyDraw, cardsDrawn, DOC_VERSION, DrawResult, emptyDoc, parseDoc, recentIds } from './collection-store';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const draw = (id: string, cards: number[], at = '2026-12-03T10:00:00.000Z'): DrawResult =>
  ({ drawId: id, packId: 'all', cardIds: cards.map(uuid), createdAt: at });

describe('collection document', () => {
  describe('pack and card counts (IDOL-417)', () => {
    const legacy = (draws: number) => JSON.stringify({ version: 1, entries: {}, draws: Array.from({ length: draws }, (_, i) => `d${i}`) });

    it('counts packs and cards drawn, duplicates included, and ignores a replay', () => {
      let { doc } = applyDraw(emptyDoc(), draw('d1', [1, 2, 3, 4, 5]));
      doc = applyDraw(doc, draw('d2', [1])).doc;
      doc = applyDraw(doc, draw('d2', [1])).doc;
      expect(doc.packs).toBe(2);
      expect(doc.packsExact).toBeTrue();
      expect(cardsDrawn(doc)).toBe(6);
    });

    it('round-trips the counter', () => {
      const { doc } = parseDoc(JSON.stringify({ ...emptyDoc(), packs: 120, packsExact: false }));
      expect(doc.packs).toBe(120);
      expect(doc.packsExact).toBeFalse();
    });

    it('treats only a stored true (or no flag) as exact', () => {
      const exact = (flag: unknown) => parseDoc(JSON.stringify({ ...emptyDoc(), packs: 3, packsExact: flag })).doc.packsExact;
      expect(exact(true)).toBeTrue();
      for (const odd of ['false', 'true', 0, 1, null, {}]) expect(exact(odd)).withContext(JSON.stringify(odd)).toBeFalse();
      const { packsExact: _, ...noFlag } = emptyDoc();
      expect(parseDoc(JSON.stringify({ ...noFlag, packs: 3 })).doc.packsExact).toBeTrue();
    });

    it('rebuilds the count from the remembered draws of a collection written before the counter', () => {
      const { doc } = parseDoc(legacy(12));
      expect(doc.packs).toBe(12);
      expect(doc.packsExact).toBeTrue();
    });

    it('calls the rebuilt count a floor once the draw memory was full', () => {
      const { doc } = parseDoc(legacy(30));
      expect(doc.packs).toBe(30);
      expect(doc.packsExact).toBeFalse();
    });

    it('never counts fewer packs than the remembered draws, and drops a bad counter', () => {
      expect(parseDoc(JSON.stringify({ version: 1, entries: {}, draws: ['a', 'b'], packs: 1 })).doc.packs).toBe(2);
      expect(parseDoc(JSON.stringify({ version: 1, entries: {}, draws: ['a'], packs: -3 })).doc.packs).toBe(1);
      expect(parseDoc(JSON.stringify({ version: 1, entries: {}, draws: [], packs: 'many' })).doc.packs).toBe(0);
    });
  });

  describe('parseDoc', () => {
    it('starts empty when nothing is stored', () => {
      expect(parseDoc(null)).toEqual({ doc: emptyDoc(), status: 'empty' });
    });

    it('round-trips what it writes', () => {
      const { doc } = applyDraw(emptyDoc(), draw('d1', [1, 2]));
      const parsed = parseDoc(JSON.stringify({ ...doc, settings: { fast: true } }));
      expect(parsed.status).toBe('ok');
      expect(parsed.doc.entries).toEqual(doc.entries);
      expect(parsed.doc.draws).toEqual(['d1']);
      expect(parsed.doc.settings.fast).toBeTrue();
    });

    it('calls unreadable data corrupt', () => {
      for (const raw of ['{', 'null', '[]', '"x"', '{"version":"1","entries":{}}', '{"version":1}', '{"version":1,"entries":[]}']) {
        expect(parseDoc(raw).status).withContext(raw).toBe('corrupt');
      }
    });

    it('drops bad entries one by one instead of the whole collection', () => {
      const raw = JSON.stringify({
        version: 1,
        entries: {
          [uuid(1)]: { quantity: 2, firstCollectedAt: '2026-12-01T00:00:00Z', lastCollectedAt: '2026-12-02T00:00:00Z' },
          [uuid(2)]: { quantity: 0, firstCollectedAt: '2026-12-01T00:00:00Z', lastCollectedAt: '2026-12-01T00:00:00Z' },
          [uuid(3)]: { quantity: 1, firstCollectedAt: 'yesterday-ish', lastCollectedAt: '2026-12-01T00:00:00Z' },
          '<script>': { quantity: 1, firstCollectedAt: '2026-12-01T00:00:00Z', lastCollectedAt: '2026-12-01T00:00:00Z' },
          [uuid(4)]: 'one',
        },
        draws: ['d1', 5, null],
        settings: { fast: 'yes' },
      });
      const { doc, status } = parseDoc(raw);
      expect(status).toBe('ok');
      expect(Object.keys(doc.entries)).toEqual([uuid(1)]);
      expect(doc.draws).toEqual(['d1']);
      expect(doc.settings.fast).toBeFalse();
    });

    it('upgrades an older version step by step', () => {
      // A made-up v1 → v2 step, to show the chain runs and the result is still validated.
      const upgrades = {
        1: (d: Record<string, unknown>) => ({ ...d, version: 2, entries: d['entries'], draws: ['migrated'] }),
      };
      const v1 = JSON.stringify({ version: 1, entries: { [uuid(1)]: { quantity: 1, firstCollectedAt: '2026-12-01T00:00:00Z', lastCollectedAt: '2026-12-01T00:00:00Z' } } });
      const { doc, status } = parseDoc(v1, upgrades, 2);
      expect(status).toBe('ok');
      expect(doc.version).toBe(2);
      expect(doc.draws).toEqual(['migrated']);
      expect(Object.keys(doc.entries)).toEqual([uuid(1)]);
    });

    it('treats a version with no upgrade path as corrupt', () => {
      expect(parseDoc(JSON.stringify({ version: 0, entries: {} })).status).toBe('corrupt');
    });

    it('flags data from a newer site version, keeping what it can read', () => {
      const raw = JSON.stringify({ version: DOC_VERSION + 1, entries: { [uuid(1)]: { quantity: 1, firstCollectedAt: '2026-12-01T00:00:00Z', lastCollectedAt: '2026-12-01T00:00:00Z' } } });
      const { doc, status } = parseDoc(raw);
      expect(status).toBe('newer');
      expect(doc.version).toBe(DOC_VERSION + 1);
      expect(Object.keys(doc.entries)).toEqual([uuid(1)]);
    });
  });

  describe('applyDraw', () => {
    it('adds new cards and counts repeats quietly', () => {
      const first = applyDraw(emptyDoc(), draw('d1', [1, 2], '2026-12-01T00:00:00.000Z'));
      expect(first.newIds).toEqual([uuid(1), uuid(2)]);
      const second = applyDraw(first.doc, draw('d2', [2, 3], '2026-12-02T00:00:00.000Z'));
      expect(second.newIds).toEqual([uuid(3)]);
      expect(second.doc.entries[uuid(2)]).toEqual({
        quantity: 2, firstCollectedAt: '2026-12-01T00:00:00.000Z', lastCollectedAt: '2026-12-02T00:00:00.000Z',
      });
    });

    it('applies the same draw only once', () => {
      const once = applyDraw(emptyDoc(), draw('d1', [1]));
      const twice = applyDraw(once.doc, draw('d1', [1]));
      expect(twice.applied).toBeFalse();
      expect(twice.doc).toBe(once.doc);
      expect(twice.doc.entries[uuid(1)].quantity).toBe(1);
    });

    it('does not mutate the document it was given', () => {
      const doc = emptyDoc();
      applyDraw(doc, draw('d1', [1]));
      expect(doc).toEqual(emptyDoc());
    });

    it('remembers a bounded number of draws', () => {
      let doc = emptyDoc();
      for (let i = 0; i < 50; i++) doc = applyDraw(doc, draw(`d${i}`, [1])).doc;
      expect(doc.draws.length).toBe(30);
      expect(doc.draws.at(-1)).toBe('d49');
      expect(doc.entries[uuid(1)].quantity).toBe(50);
    });
  });

  it('lists the most recently collected cards first', () => {
    let doc = emptyDoc();
    doc = applyDraw(doc, draw('a', [1], '2026-12-01T00:00:00.000Z')).doc;
    doc = applyDraw(doc, draw('b', [2], '2026-12-03T00:00:00.000Z')).doc;
    doc = applyDraw(doc, draw('c', [3, 1], '2026-12-02T00:00:00.000Z')).doc;
    expect(recentIds(doc, 2)).toEqual([uuid(2), uuid(3)]);
  });
});
