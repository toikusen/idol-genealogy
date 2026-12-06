import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AnalyticsService } from '../../core/analytics.service';
import { COPY } from '../../pages/collection/collection.copy';

/**
 * Master switch for every link into COLLECTION from member and group pages.
 * Off until COLLECTION is ready (IDOL-025); /gacha and /collection stay reachable by URL.
 */
export const COLLECTION_ENTRY_ENABLED = false;

/**
 * Link card from a group or member page into idolmaps COLLECTION. From a
 * member page it opens their group's pack (or ALL IDOLS for a solo member),
 * and says so: a random pack, the same odds for everyone, no promise of
 * this member.
 */
@Component({
  selector: 'app-collection-entry',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (enabled) {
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
  private readonly analytics = inject(AnalyticsService);

  protected track(): void {
    // Which kind of page, never which member or group.
    this.analytics.trackEvent('collection_entry_click', { entry_page: this.page() });
  }
}
