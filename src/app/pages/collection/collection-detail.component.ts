import {
  ChangeDetectionStrategy, Component, computed, ElementRef, inject, output, signal, viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { AnalyticsService } from '../../core/analytics.service';
import { cardPath, CollectionCard } from '../../core/collection-catalog';
import { CollectionEntry } from '../../core/collection-store';
import { CollectionCardComponent } from './collection-card.component';
import { CollectionShareComponent } from './collection-share.component';
import { COPY, groupLabel } from './collection.copy';

/**
 * One card, large, with the way out to the idol's own pages. The card is
 * capped at 300 px wide: the smallest sources are 320 px, so it is never
 * blown up much further than the photo allows.
 */
@Component({
  selector: 'app-collection-detail',
  standalone: true,
  imports: [RouterLink, CollectionCardComponent, CollectionShareComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './collection-detail.component.css',
  template: `
    <dialog class="dt" #dialog [attr.aria-label]="card()?.name" (click)="$event.target === dialog && close()" (close)="card.set(null); closed.emit()">
      @if (card(); as c) {
        <app-collection-card class="dt__card" [card]="c" [tilt]="true" [foil]="true" [missing]="missing()" [photoWidth]="1000" />
        <div class="dt__info">
          <p class="dt__name">{{ c.name }}</p>
          @if (c.roman) { <p class="dt__roman">{{ c.roman }}</p> }
          <p class="dt__groups">{{ groupNames() }}</p>
          @if (entry(); as e) {
            <p class="dt__meta">{{ t.collectedOn(date(e.firstCollectedAt)) }}・{{ t.quantity(e.quantity) }}</p>
          } @else if (missing()) {
            <p class="dt__meta">{{ t.missing }}</p>
          }
          @if (!c.active) { <p class="dt__meta">{{ t.photoWithdrawn }}</p> }
          @else if (!c.isCurrent) { <p class="dt__meta">{{ c.overseasGroup ? t.overseasMember : t.formerMember }}</p> }
        </div>
        <div class="dt__actions">
          <a class="dt__btn dt__btn--primary" [routerLink]="['/member', c.memberId]" (click)="leave('member')">{{ t.meet }} →</a>
          @if (c.groups[0]; as g) {
            <a class="dt__btn" [routerLink]="['/group', g.id]" (click)="leave('group')">{{ t.groupPage }}</a>
          }
          @if (entry() && c.active) {
            <button type="button" class="dt__btn" (click)="share.open()">{{ t.share }}</button>
          }
          <button type="button" class="dt__btn dt__btn--ghost" (click)="close()">{{ t.close }}</button>
        </div>
        <app-collection-share #share [cards]="[c]" kind="card" [path]="cardPath(c.id)" />
      }
    </dialog>
  `,
})
export class CollectionDetailComponent {
  protected readonly t = COPY;
  protected readonly cardPath = cardPath;
  protected readonly card = signal<CollectionCard | null>(null);
  protected readonly entry = signal<CollectionEntry | null>(null);
  /** Not collected yet and still in the pool; a card that left the pool is never "missing" (bookCards). */
  protected readonly missing = signal(false);
  /** The dialog closed, however it was closed. */
  readonly closed = output<void>();
  protected readonly groupNames = computed(() => (this.card() ? groupLabel(this.card()!) : ''));

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly analytics = inject(AnalyticsService);

  show(card: CollectionCard, entry: CollectionEntry | null, missing = !entry): void {
    this.card.set(card);
    this.entry.set(entry);
    this.missing.set(!entry && missing);
    if (!this.dialog().nativeElement.open) this.dialog().nativeElement.showModal();
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  protected date(iso: string): string {
    return new Date(iso).toLocaleDateString('zh-TW', { year: 'numeric', month: 'numeric', day: 'numeric' });
  }

  /** No member id in the event: the numbers must not add up to a popularity table. */
  protected leave(target: 'member' | 'group'): void {
    this.analytics.trackEvent(target === 'member' ? 'member_detail_click' : 'group_detail_click', { from: 'collection_card' });
    this.close();
  }
}
