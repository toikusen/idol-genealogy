import { afterNextRender, ChangeDetectionStrategy, Component, computed, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AnalyticsService } from '../../core/analytics.service';
import { byName, Catalog, CollectionCard, isCardId } from '../../core/collection-catalog';
import { CollectionCatalogService } from '../../core/collection-catalog.service';
import { collectionGoals } from '../../core/collection-goals';
import { cardsDrawn, recentIds } from '../../core/collection-store';
import { CollectionStorageService } from '../../core/collection-storage.service';
import { SeoService } from '../../core/seo.service';
import { CollectionCardComponent } from './collection-card.component';
import { CollectionDetailComponent } from './collection-detail.component';
import { COPY } from './collection.copy';

const PAGE = 48;

export type BookShow = 'all' | 'owned' | 'missing';
export type BookSort = 'name' | 'date';

export interface BookFilter { query: string; groupId: string; show: BookShow; sort: BookSort }

/** The card a shared link (cardPath, ?card=<id>) asks for, if the catalog has it. */
export function linkedCard(catalog: Catalog, id: string | null): CollectionCard | null {
  return isCardId(id) ? catalog.cards.get(id) ?? null : null;
}

/** Shown as "missing": not collected and still in the pool. A card that left the pool never is. */
export function isMissing(catalog: Catalog, entries: Readonly<Record<string, unknown>>, id: string): boolean {
  return !entries[id] && catalog.pool.includes(id);
}

/**
 * Which cards the book lists. Current cards are listed whether collected or
 * not; cards that left the pool (graduated, taken down) only when collected,
 * and never as "missing". Pure, for tests.
 */
export function bookCards(
  catalog: Catalog,
  entries: Readonly<Record<string, { firstCollectedAt: string }>>,
  filter: BookFilter,
): CollectionCard[] {
  const pool = new Set(catalog.pool);
  const q = filter.query.trim().toLowerCase();
  const list = [...catalog.cards.values()].filter(card => {
    const owned = !!entries[card.id];
    if (!owned && !pool.has(card.id)) return false;
    if (filter.show === 'owned' && !owned) return false;
    if (filter.show === 'missing' && owned) return false;
    if (filter.groupId && !card.groups.some(g => g.id === filter.groupId)) return false;
    if (!q) return true;
    return [card.name, card.roman ?? '', card.formerGroup ?? '', card.overseasGroup ?? '', ...card.groups.map(g => g.name)].some(s => s.toLowerCase().includes(q));
  });
  if (filter.sort === 'name') return list.sort(byName);
  // Date: most recently collected first; cards not collected yet follow, by name.
  return list.sort((a, b) => {
    const da = entries[a.id]?.firstCollectedAt ?? '';
    const db = entries[b.id]?.firstCollectedAt ?? '';
    return da === db ? byName(a, b) : db.localeCompare(da);
  });
}

/** /collection: the guest's own collection book. Private, never indexed. */
@Component({
  selector: 'app-collection-book',
  standalone: true,
  imports: [RouterLink, CollectionCardComponent, CollectionDetailComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './collection-book.component.html',
  styleUrls: ['./collection-fonts.css', './collection-ui.css', './collection-book.component.css'],
})
export class CollectionBookComponent {
  private readonly catalogService = inject(CollectionCatalogService);
  protected readonly storage = inject(CollectionStorageService);
  private readonly analytics = inject(AnalyticsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly linkedId = this.route.snapshot.queryParamMap.get('card');
  protected readonly t = COPY;

  protected readonly loadState = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly catalog = signal<Catalog | null>(null);
  protected readonly query = signal('');
  protected readonly groupId = signal('');
  protected readonly show = signal<BookShow>('all');
  protected readonly sort = signal<BookSort>('name');
  protected readonly limit = signal(PAGE);
  protected readonly showAllGroups = signal(false);

  private readonly entries = computed(() => this.storage.doc().entries);
  protected readonly owned = computed(() => this.catalog()?.pool.filter(id => this.entries()[id]).length ?? 0);
  protected readonly groups = computed(() => (this.catalog()?.groups ?? []).map(g => ({
    id: g.id, name: g.name, total: g.cardIds.length, have: g.cardIds.filter(id => this.entries()[id]).length,
  })));
  protected readonly drawn = computed(() => cardsDrawn(this.storage.doc()));
  protected readonly groupsDone = computed(() => this.groups().filter(g => g.have === g.total).length);
  protected readonly goals = computed(() => {
    const catalog = this.catalog();
    return catalog ? collectionGoals(catalog, this.entries()) : [];
  });
  protected readonly visibleGroups = computed(() =>
    this.showAllGroups() ? this.groups() : this.groups().filter(g => g.have > 0));
  protected readonly recent = computed(() => {
    const cards = this.catalog()?.cards;
    return cards ? recentIds(this.storage.doc(), 8).map(id => cards.get(id)).filter((c): c is CollectionCard => !!c) : [];
  });
  protected readonly list = computed(() => {
    const catalog = this.catalog();
    if (!catalog) return [];
    return bookCards(catalog, this.entries(), { query: this.query(), groupId: this.groupId(), show: this.show(), sort: this.sort() });
  });
  protected readonly page = computed(() => this.list().slice(0, this.limit()));

  protected readonly detail = viewChild.required(CollectionDetailComponent);

  constructor() {
    const seo = inject(SeoService);
    seo.setPage(COPY.seoBookTitle, COPY.seoBookDescription, '/collection');
    seo.setRobotsNoIndex(true);
    afterNextRender(() => {
      this.analytics.trackEvent('collection_view', { page: 'book' });
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    this.loadState.set('loading');
    try {
      const catalog = await this.catalogService.load();
      this.catalog.set(catalog);
      this.loadState.set('ready');
      const card = linkedCard(catalog, this.linkedId);
      if (card) this.open(card);
    } catch {
      this.loadState.set('failed');
    }
  }

  protected setFilter<K extends keyof BookFilter>(key: K, value: BookFilter[K]): void {
    ({ query: this.query, groupId: this.groupId, show: this.show, sort: this.sort } as Record<keyof BookFilter, { set(v: unknown): void }>)[key].set(value);
    this.limit.set(PAGE);
  }

  protected open(card: CollectionCard): void {
    const catalog = this.catalog();
    this.detail().show(card, this.entries()[card.id] ?? null, !!catalog && isMissing(catalog, this.entries(), card.id));
  }

  /** A shared card link opens its card once: closing it drops ?card= (replaceState), so a reload doesn't reopen it. */
  protected onDetailClosed(): void {
    if (!this.route.snapshot.queryParamMap.has('card')) return;
    void this.router.navigate([], { relativeTo: this.route, queryParams: { card: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected isOwned(card: CollectionCard): boolean {
    return !!this.entries()[card.id];
  }
}
