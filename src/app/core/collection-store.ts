/**
 * idolmaps COLLECTION guest collection document: pure, framework-free.
 * The service in collection-storage.service.ts keeps it in localStorage.
 */
import { isCardId } from './collection-catalog';

export const DOC_VERSION = 1;
/** Draw ids remembered for idempotency. A replay older than this many packs is not expected. */
const DRAW_MEMORY = 30;

export interface CollectionEntry {
  quantity: number;
  firstCollectedAt: string;
  lastCollectedAt: string;
}

export interface CollectionSettings {
  /** Quick opening: shorter animation, cards flip themselves. */
  fast: boolean;
}

export interface CollectionDoc {
  version: number;
  entries: Readonly<Record<string, CollectionEntry>>;
  /** Most recent draw ids, newest last. */
  draws: readonly string[];
  settings: CollectionSettings;
}

export interface DrawResult {
  drawId: string;
  /** 'all' or the group id the pack was drawn from. */
  packId: string;
  cardIds: readonly string[];
  createdAt: string;
}

export type ParseStatus = 'empty' | 'ok' | 'corrupt' | 'newer';

export const emptyDoc = (): CollectionDoc => ({ version: DOC_VERSION, entries: {}, draws: [], settings: { fast: false } });

/** version n → n + 1. Empty while there is only one version; tests inject their own. */
export type Upgrades = Readonly<Record<number, (doc: Record<string, unknown>) => Record<string, unknown>>>;
export const UPGRADES: Upgrades = {};

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isTime = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/**
 * Reads a stored document.
 *
 * - `empty`: nothing stored. `corrupt`: unreadable; the caller backs up the raw
 *   string before anything overwrites it. `newer`: written by a newer version of
 *   the site; the caller must not overwrite it.
 * - Older versions are upgraded step by step.
 * - Entries that don't look right (bad id, bad count, bad dates) are dropped
 *   one by one, so a single bad entry doesn't cost the whole collection.
 */
export function parseDoc(
  raw: string | null,
  upgrades: Upgrades = UPGRADES,
  current = DOC_VERSION,
): { doc: CollectionDoc; status: ParseStatus } {
  if (raw === null) return { doc: emptyDoc(), status: 'empty' };
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { doc: emptyDoc(), status: 'corrupt' };
  }
  if (!isObject(data) || !Number.isInteger(data['version']) || !isObject(data['entries'])) {
    return { doc: emptyDoc(), status: 'corrupt' };
  }
  let version = data['version'] as number;
  if (version > current) return { doc: { ...sanitize(data), version }, status: 'newer' };
  while (version < current) {
    const step = upgrades[version];
    if (!step) return { doc: emptyDoc(), status: 'corrupt' };
    data = step(data as Record<string, unknown>);
    version += 1;
  }
  return { doc: { ...sanitize(data as Record<string, unknown>), version: current }, status: 'ok' };
}

function sanitize(data: Record<string, unknown>): Omit<CollectionDoc, 'version'> {
  const entries: Record<string, CollectionEntry> = {};
  for (const [id, e] of Object.entries(isObject(data['entries']) ? data['entries'] : {})) {
    if (!isCardId(id) || !isObject(e)) continue;
    const { quantity, firstCollectedAt, lastCollectedAt } = e;
    if (!Number.isInteger(quantity) || (quantity as number) < 1 || !isTime(firstCollectedAt) || !isTime(lastCollectedAt)) continue;
    entries[id] = { quantity: quantity as number, firstCollectedAt, lastCollectedAt };
  }
  const draws = Array.isArray(data['draws']) ? data['draws'].filter((d): d is string => typeof d === 'string').slice(-DRAW_MEMORY) : [];
  const settings = isObject(data['settings']) ? data['settings'] : {};
  return { entries, draws, settings: { fast: settings['fast'] === true } };
}

/**
 * Adds one pack to the collection. Idempotent: a draw id that is already in
 * the document changes nothing, so a replay (double tap, retry, a second tab
 * delivering the same write) can't count a pack twice.
 */
export function applyDraw(doc: CollectionDoc, draw: DrawResult): { doc: CollectionDoc; applied: boolean; newIds: string[] } {
  if (doc.draws.includes(draw.drawId)) return { doc, applied: false, newIds: [] };
  const entries = { ...doc.entries };
  const newIds: string[] = [];
  for (const id of new Set(draw.cardIds)) {
    const was = entries[id];
    if (!was) newIds.push(id);
    entries[id] = was
      ? { ...was, quantity: was.quantity + 1, lastCollectedAt: draw.createdAt }
      : { quantity: 1, firstCollectedAt: draw.createdAt, lastCollectedAt: draw.createdAt };
  }
  return { doc: { ...doc, entries, draws: [...doc.draws, draw.drawId].slice(-DRAW_MEMORY) }, applied: true, newIds };
}

/** Collected card ids, most recently first collected first. */
export function recentIds(doc: CollectionDoc, limit: number): string[] {
  return Object.entries(doc.entries)
    .sort(([, a], [, b]) => b.firstCollectedAt.localeCompare(a.firstCollectedAt))
    .slice(0, limit)
    .map(([id]) => id);
}
