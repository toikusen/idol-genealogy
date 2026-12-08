import { ChangeDetectionStrategy, Component, PLATFORM_ID, computed, effect, inject, input, signal } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { RouterLink } from '@angular/router';
import { AnalyticsService } from '../../core/analytics.service';
import { CollectionCatalogService } from '../../core/collection-catalog.service';
import { packPool } from '../../core/collection-catalog';
import { COPY } from '../../pages/collection/collection.copy';

/**
 * Master switch for every link into COLLECTION: member and group pages and the home carousel.
 * /gacha and /collection stay reachable by URL either way.
 */
export const COLLECTION_ENTRY_ENABLED = true;

/** Where an entry into COLLECTION was tapped; sent as `source` on gacha_entry_click (IDOL-041). */
export type GachaEntrySource = 'group' | 'member' | 'home_banner';

/** Sends gacha_entry_click: which kind of entry, never which member or group (no popularity ranking from GA). */
export function trackGachaEntry(analytics: Pick<AnalyticsService, 'trackEvent'>, source: GachaEntrySource): void {
  analytics.trackEvent('gacha_entry_click', { source });
}

/**
 * Link card from a group or member page into idolmaps COLLECTION. From a
 * member page it opens their group's pack (or ALL IDOLS for a solo member),
 * and says so: a random pack, the same odds for everyone, no promise of
 * this member. On a group page it shows only once the catalogue confirms the
 * group has members to draw.
 */
@Component({
  selector: 'app-collection-entry',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (enabled && visible()) {
    <a routerLink="/gacha" [queryParams]="groupId() ? { group: groupId() } : {}" class="cl-entry" (click)="track()">
      <span class="cl-entry__text">
        <strong class="cl-entry__title">{{ title() }}</strong>
        <span class="cl-entry__sub">{{ page() === 'group' ? t.entryGroupSub : t.entryMemberSub }}</span>
      </span>
      <span class="cl-entry__cta" aria-hidden="true">{{ t.entryCta }}</span>
    </a>
    }
  `,
  styles: `
    .cl-entry {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin: 16px 0 0;
      padding: 14px 18px;
      border-radius: 18px;
      text-decoration: none;
      color: var(--text-primary);
      background: var(--bg-surface);
      border: 1px solid rgba(75, 58, 143, 0.28);
      transition: border-color 0.2s ease;
    }
    .cl-entry:hover, .cl-entry:focus-visible { border-color: rgba(75, 58, 143, 0.6); }
    .cl-entry__text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .cl-entry__title { font-size: 1rem; letter-spacing: 0.04em; color: var(--text-heading); overflow-wrap: anywhere; }
    .cl-entry__sub { font-size: 0.78rem; color: var(--text-faint-70); }
    .cl-entry__cta {
      flex: none;
      padding: 8px 16px;
      border-radius: 999px;
      background: #211b38;
      color: #fdf4f9;
      font-size: 0.85rem;
      font-weight: 700;
      white-space: nowrap;
    }
  `,
})
export class CollectionEntryComponent {
  readonly page = input.required<'member' | 'group'>();
  /** The group whose pack opens; null opens ALL IDOLS. */
  readonly groupId = input<string | null>(null);
  readonly groupName = input('');

  protected readonly enabled = COLLECTION_ENTRY_ENABLED;
  protected readonly t = COPY;
  protected readonly title = computed(() => {
    if (this.page() === 'group') return COPY.entryGroupTitle;
    return this.groupId() ? COPY.entryMemberTitle(this.groupName()) : COPY.entryMemberSoloTitle;
  });
  /** Group pages: whether that group's pack has anyone to draw; null until the catalogue answers. */
  private readonly groupHasPool = signal<boolean | null>(null);
  protected readonly visible = computed(() => this.page() === 'member' || this.groupHasPool() === true);
  private readonly analytics = inject(AnalyticsService);
  private readonly catalog = inject(CollectionCatalogService);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));

  constructor() {
    // ponytail: loads the whole catalogue (5-min cache, shared with /gacha) per group page;
    // a per-group count endpoint if group-page traffic makes that load matter.
    effect(() => {
      const id = this.groupId();
      this.groupHasPool.set(null);
      if (!this.enabled || !this.isBrowser || this.page() !== 'group' || !id) return;
      this.catalog.load().then(
        c => { if (this.groupId() === id) this.groupHasPool.set(packPool(c, id).length > 0); },
        () => this.groupHasPool.set(false),
      );
    });
  }

  protected track(): void {
    trackGachaEntry(this.analytics, this.page());
  }
}
