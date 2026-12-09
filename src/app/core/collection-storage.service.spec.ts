import { TestBed } from '@angular/core/testing';
import { CollectionStorageService, STORAGE_KEY } from './collection-storage.service';
import { DOC_VERSION, DrawResult } from './collection-store';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const draw = (id: string, cards: number[]): DrawResult =>
  ({ drawId: id, packId: 'all', cardIds: cards.map(uuid), createdAt: '2026-12-03T10:00:00.000Z' });
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY)!);
const create = () => TestBed.inject(CollectionStorageService);

describe('CollectionStorageService', () => {
  const clear = () => Object.keys(localStorage).filter(k => k.startsWith(STORAGE_KEY)).forEach(k => localStorage.removeItem(k));

  beforeEach(() => {
    clear();
    TestBed.configureTestingModule({});
  });
  afterEach(clear);

  it('writes each pack once, and survives a reload', () => {
    const service = create();
    const result = service.commit(draw('d1', [1, 2]));
    expect(result).toEqual({ saved: true, newIds: [uuid(1), uuid(2)], before: {} });
    // Double tap / replay of the same pack.
    expect(service.commit(draw('d1', [1, 2])).newIds).toEqual([]);
    expect(stored().entries[uuid(1)].quantity).toBe(1);

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({});
    const reloaded = create();
    expect(reloaded.count()).toBe(2);
    expect(reloaded.issue()).toBeNull();
  });

  it('starts from what is stored now, so another tab’s pack is not overwritten', () => {
    const service = create();
    service.commit(draw('mine-1', [1]));
    // Another tab writes a pack the service has not seen.
    const other = stored();
    other.entries[uuid(9)] = { quantity: 1, firstCollectedAt: '2026-12-03T09:00:00.000Z', lastCollectedAt: '2026-12-03T09:00:00.000Z' };
    other.draws.push('other-1');
    localStorage.setItem(STORAGE_KEY, JSON.stringify(other));

    service.commit(draw('mine-2', [2]));
    expect(Object.keys(stored().entries).sort()).toEqual([uuid(1), uuid(2), uuid(9)].sort());
  });

  it('follows another tab through the storage event', () => {
    const service = create();
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: DOC_VERSION, entries: { [uuid(5)]: { quantity: 3, firstCollectedAt: '2026-12-01T00:00:00Z', lastCollectedAt: '2026-12-02T00:00:00Z' } }, draws: [], settings: { fast: true } }));
    window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }));
    expect(service.count()).toBe(1);
    expect(service.doc().settings.fast).toBeTrue();
  });

  it('says so when the pack did not fit, and keeps it on screen', () => {
    const service = create();
    const quota = new DOMException('full', 'QuotaExceededError');
    spyOn(Storage.prototype, 'setItem').and.throwError(quota);
    const result = service.commit(draw('d1', [1]));
    expect(result.saved).toBeFalse();
    expect(service.issue()).toBe('quota');
    expect(service.persistent()).toBeFalse();
    expect(service.count()).toBe(1);
  });

  it('reports the stored collection as `before`, not the screen, after a failed save (IDOL-049 R1)', () => {
    const service = create();
    service.commit(draw('d1', [1]));
    const setItem = spyOn(Storage.prototype, 'setItem').and.throwError(new DOMException('full', 'QuotaExceededError'));
    expect(service.commit(draw('d2', [2])).saved).toBeFalse();
    expect(Object.keys(service.doc().entries)).toEqual([uuid(1), uuid(2)]);
    setItem.and.callThrough();
    const third = service.commit(draw('d3', [3]));
    expect(third.saved).toBeTrue();
    // Storage never got pack 2: the screen's {1, 2} is not what pack 3 was added to.
    expect(Object.keys(third.before)).toEqual([uuid(1)]);
  });

  it('works in memory, and says so, when storage is blocked', () => {
    spyOn(Storage.prototype, 'setItem').and.throwError(new DOMException('denied', 'SecurityError'));
    const service = create();
    expect(service.issue()).toBe('unavailable');
    expect(service.commit(draw('d1', [1])).saved).toBeFalse();
    expect(service.count()).toBe(1);
  });

  it('backs up unreadable data before starting over', () => {
    localStorage.setItem(STORAGE_KEY, '{"version":1,"entries":');
    const service = create();
    expect(service.issue()).toBe('recovered');
    expect(service.persistent()).toBeTrue();
    const backups = Object.keys(localStorage).filter(k => k.startsWith(`${STORAGE_KEY}.backup.`));
    expect(backups.length).toBe(1);
    expect(localStorage.getItem(backups[0])).toBe('{"version":1,"entries":');
    expect(service.commit(draw('d1', [1])).saved).toBeTrue();
  });

  it('never overwrites data written by a newer version of the site', () => {
    const newer = JSON.stringify({ version: DOC_VERSION + 1, entries: {}, future: 'field' });
    localStorage.setItem(STORAGE_KEY, newer);
    const service = create();
    expect(service.issue()).toBe('newer');
    expect(service.commit(draw('d1', [1])).saved).toBeFalse();
    service.setFast(true);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(newer);
  });

  it('an older tab stops writing once a newer version has written, even before the storage event arrives', () => {
    const service = create();
    service.commit(draw('d1', [1]));
    const newer = JSON.stringify({ version: DOC_VERSION + 1, entries: {}, future: 'field' });
    localStorage.setItem(STORAGE_KEY, newer);

    expect(service.commit(draw('d2', [2])).saved).toBeFalse();
    service.setFast(true);
    expect(localStorage.getItem(STORAGE_KEY)).toBe(newer);
    expect(service.issue()).toBe('newer');
  });

  it('remembers the quick-open preference', () => {
    create().setFast(true);
    expect(stored().settings.fast).toBeTrue();
  });

  it('keeps the pack count through setFast (IDOL-417)', () => {
    const service = create();
    service.commit(draw('d1', [1]));
    service.commit(draw('d2', [2]));
    service.setFast(true);
    expect(stored().packs).toBe(2);
    expect(service.doc().packs).toBe(2);
    expect(service.doc().packsExact).toBeTrue();
  });

  it('counts on from a full legacy draw memory and stays a floor (IDOL-417)', () => {
    const draws = Array.from({ length: 30 }, (_, i) => `legacy-${i}`);
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ version: DOC_VERSION, entries: {}, draws, settings: { fast: false } }));
    const service = create();
    expect(service.doc().packs).toBe(30);
    expect(service.commit(draw('d31', [1])).saved).toBeTrue();
    expect(service.doc().packs).toBe(31);
    expect(service.doc().packsExact).toBeFalse();
    expect(stored()).toEqual(jasmine.objectContaining({ packs: 31, packsExact: false }));
  });
});
