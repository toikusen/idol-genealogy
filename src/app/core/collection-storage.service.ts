import { Injectable, NgZone, PLATFORM_ID, computed, inject, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { applyDraw, CollectionDoc, DrawResult, emptyDoc, parseDoc } from './collection-store';

export const STORAGE_KEY = 'idolmaps.collection';
const BACKUP_PREFIX = 'idolmaps.collection.backup.';

/**
 * Why the collection is not (fully) in the browser's storage:
 * - unavailable: storage is blocked (private mode, site data disabled…).
 * - quota: the last write did not fit.
 * - newer: a newer version of the site wrote it; we read but never overwrite.
 * - recovered: the stored data was unreadable; it was backed up and we started over.
 */
export type StorageIssue = 'unavailable' | 'quota' | 'newer' | 'recovered' | null;

export interface CommitResult {
  /** True only when the pack is in localStorage now. */
  saved: boolean;
  /** Cards that were not in the collection before this pack. */
  newIds: string[];
  /**
   * The collection this pack was applied to: what storage held, not what the screen showed. After a
   * failed save the screen still has that pack; goals must be measured from storage or a later pack
   * that crosses a goal only together with it would never unlock the badge (IDOL-049 R1).
   */
  before: CollectionDoc['entries'];
}

/**
 * The guest collection, kept in this browser's localStorage under one key.
 *
 * Every write starts from what is stored right now (another tab may have
 * written since we last looked), applies the pack, and writes back. Packs
 * are applied by draw id, so the same pack is never counted twice.
 */
@Injectable({ providedIn: 'root' })
export class CollectionStorageService {
  private readonly zone = inject(NgZone);
  private readonly store: Storage | null;
  private readonly docState = signal<CollectionDoc>(emptyDoc());
  private readonly issueState = signal<StorageIssue>(null);

  readonly doc = this.docState.asReadonly();
  readonly issue = this.issueState.asReadonly();
  readonly count = computed(() => Object.keys(this.docState().entries).length);
  /** False when what is on screen may be lost on reload. */
  readonly persistent = computed(() => this.issueState() === null || this.issueState() === 'recovered');

  constructor() {
    const browser = isPlatformBrowser(inject(PLATFORM_ID));
    this.store = browser ? openStorage() : null;
    if (!browser) return;
    if (!this.store) {
      this.issueState.set('unavailable');
      return;
    }
    this.load();
    // Another tab wrote: follow it. Outside the zone; the signal update is what re-renders.
    this.zone.runOutsideAngular(() => window.addEventListener('storage', event => {
      if (event.key === STORAGE_KEY || event.key === null) this.zone.run(() => this.load());
    }));
  }

  /** Writes one pack. Safe to call twice with the same draw. */
  commit(draw: DrawResult): CommitResult {
    const latest = this.read();
    const { doc, applied, newIds } = applyDraw(latest, draw);
    if (!applied) return { saved: this.persistent(), newIds, before: latest.entries };
    return { saved: this.write(doc), newIds, before: latest.entries };
  }

  setFast(fast: boolean): void {
    const latest = this.read();
    if (latest.settings.fast === fast) return;
    this.write({ ...latest, settings: { ...latest.settings, fast } });
  }

  /** Current stored document (or the in-memory one when storage can't be used). */
  private read(): CollectionDoc {
    if (!this.store || this.issueState() === 'newer') return this.docState();
    try {
      const { doc, status } = parseDoc(this.store.getItem(STORAGE_KEY));
      // A newer site wrote it since we loaded (its storage event may not have reached us yet):
      // stop here, so this older tab never overwrites data it does not understand.
      if (status === 'newer') {
        this.issueState.set('newer');
        return this.docState();
      }
      return status === 'corrupt' ? this.docState() : doc;
    } catch {
      return this.docState();
    }
  }

  /** Always updates the screen; returns whether it also reached storage. */
  private write(doc: CollectionDoc): boolean {
    this.docState.set(doc);
    if (!this.store || this.issueState() === 'newer' || this.issueState() === 'unavailable') return false;
    try {
      this.store.setItem(STORAGE_KEY, JSON.stringify(doc));
      if (this.issueState() === 'quota') this.issueState.set(null);
      return true;
    } catch (e) {
      this.issueState.set(isQuotaError(e) ? 'quota' : 'unavailable');
      return false;
    }
  }

  private load(): void {
    let raw: string | null;
    try {
      raw = this.store!.getItem(STORAGE_KEY);
    } catch {
      this.issueState.set('unavailable');
      return;
    }
    const { doc, status } = parseDoc(raw);
    if (status === 'corrupt') {
      // Keep the unreadable copy before anything overwrites it.
      try {
        this.store!.setItem(BACKUP_PREFIX + Date.now(), raw ?? '');
        this.store!.setItem(STORAGE_KEY, JSON.stringify(doc));
        this.issueState.set('recovered');
      } catch (e) {
        this.issueState.set(isQuotaError(e) ? 'quota' : 'unavailable');
      }
    } else if (status === 'newer') {
      this.issueState.set('newer');
    } else if (this.issueState() === 'newer') {
      this.issueState.set(null);
    }
    this.docState.set(doc);
  }
}

/** localStorage, or null when the browser refuses it (some private modes throw on access). */
function openStorage(): Storage | null {
  try {
    const s = window.localStorage;
    const probe = `${STORAGE_KEY}.probe`;
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch (e) {
    // Full, but readable: the collection can still be shown, and writes report the quota.
    if (isQuotaError(e)) {
      try { return window.localStorage; } catch { return null; }
    }
    return null;
  }
}

function isQuotaError(e: unknown): boolean {
  return e instanceof DOMException && (e.name === 'QuotaExceededError' || e.name === 'NS_ERROR_DOM_QUOTA_REACHED' || e.code === 22);
}
