import { afterNextRender, ChangeDetectionStrategy, Component, computed, DestroyRef, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AnalyticsService } from '../../core/analytics.service';
import { byName, Catalog, CollectionCard, isCardId } from '../../core/collection-catalog';
import { CollectionCatalogService } from '../../core/collection-catalog.service';
import { CollectionStorageService } from '../../core/collection-storage.service';
import { SeoService } from '../../core/seo.service';
import { SupabaseService } from '../../core/supabase.service';
import { SupabaseImgPipe } from '../../shared/supabase-img.pipe';
import { CollectionCardComponent } from './collection-card.component';
import { CollectionDetailComponent } from './collection-detail.component';
import { CollectionShareComponent } from './collection-share.component';
import { COPY } from './collection.copy';

/** /collection/groups/:id: one group's page in the guest's collection book. Private, never indexed. */
@Component({
  selector: 'app-collection-group',
  standalone: true,
  imports: [RouterLink, SupabaseImgPipe, CollectionCardComponent, CollectionDetailComponent, CollectionShareComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './collection-group.component.html',
  styleUrls: ['./collection-fonts.css', './collection-ui.css', './collection-book.component.css', './collection-group.component.css'],
})
export class CollectionGroupComponent {
  private readonly catalogService = inject(CollectionCatalogService);
  private readonly supabase = inject(SupabaseService);
  protected readonly storage = inject(CollectionStorageService);
  private readonly analytics = inject(AnalyticsService);
  private readonly seo = inject(SeoService);
  protected readonly t = COPY;

  protected readonly id = signal('');
  protected readonly loadState = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly catalog = signal<Catalog | null>(null);
  protected readonly photo = signal<string | null>(null);
  protected readonly group = computed(() => this.catalog()?.groups.find(g => g.id === this.id()) ?? null);
  protected readonly cards = computed(() => {
    const catalog = this.catalog();
    const group = this.group();
    if (!catalog || !group) return [];
    return group.cardIds.map(id => catalog.cards.get(id)!).sort(byName);
  });
  protected readonly have = computed(() => this.cards().filter(c => this.storage.doc().entries[c.id]).length);
  protected readonly complete = computed(() => this.cards().length > 0 && this.have() === this.cards().length);

  protected readonly detail = viewChild.required(CollectionDetailComponent);

  constructor() {
    this.seo.setPage(COPY.seoBookTitle, COPY.seoBookDescription, '/collection');
    this.seo.setRobotsNoIndex(true);
    inject(ActivatedRoute).paramMap.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe(params => {
      const id = params.get('id') ?? '';
      this.id.set(isCardId(id) ? id : '');
      this.photo.set(null);
      if (this.catalog()) void this.loadPhoto();
    });
    afterNextRender(() => {
      this.analytics.trackEvent('collection_view', { page: 'group' });
      void this.load();
    });
  }

  protected async load(): Promise<void> {
    this.loadState.set('loading');
    try {
      this.catalog.set(await this.catalogService.load());
      this.loadState.set('ready');
      const name = this.group()?.name;
      if (name) this.seo.setPage(`${COPY.groupBook(name)}｜idolmaps COLLECTION`, COPY.seoBookDescription, '/collection');
      void this.loadPhoto();
    } catch {
      this.loadState.set('failed');
    }
  }

  /** The group's own picture, read-only; the page works without it. */
  private async loadPhoto(): Promise<void> {
    if (!this.id()) return;
    const { data } = await this.supabase.client.from('groups').select('photo_url').eq('id', this.id()).maybeSingle();
    this.photo.set((data as { photo_url: string | null } | null)?.photo_url ?? null);
  }

  protected open(card: CollectionCard): void {
    this.detail().show(card, this.storage.doc().entries[card.id] ?? null);
  }

  protected isOwned(card: CollectionCard): boolean {
    return !!this.storage.doc().entries[card.id];
  }

  protected trackGroupDetail(): void {
    this.analytics.trackEvent('group_detail_click', { from: 'collection_group' });
  }
}
