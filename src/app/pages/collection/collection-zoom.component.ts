import {
  ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, OnDestroy, output, signal, viewChild,
} from '@angular/core';
import { AnalyticsService } from '../../core/analytics.service';
import { cardPath, CollectionCard } from '../../core/collection-catalog';
import { CollectionCardComponent } from './collection-card.component';
import { CollectionShareComponent } from './collection-share.component';
import { COPY } from './collection.copy';

/** Index `step` away from `i` in a pack of `n`, wrapping both ways (IDOL-029: the first card's previous is the last). */
export const wrapIndex = (i: number, step: number, n: number) => (n ? (((i + step) % n) + n) % n : 0);

const OPEN_MS = 180;
const CLOSE_MS = 140;

/**
 * The pack's overview, one card large (IDOL-029 A-final-zoom): previous / next around the pack in order,
 * "share this card", close back to the card it came from. A native modal <dialog>: the page behind is inert
 * and Esc closes it.
 */
@Component({
  selector: 'app-collection-zoom',
  standalone: true,
  imports: [CollectionCardComponent, CollectionShareComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./collection-ui.css', './collection-zoom.component.css'],
  template: `
    <dialog class="zm" #dialog [attr.aria-label]="t.zoomDialog" [class.is-closing]="closing()"
            (cancel)="$event.preventDefault(); close()" (click)="$event.target === dialog && close()"
            (keydown.arrowleft)="step(-1)" (keydown.arrowright)="step(1)">
      @if (card(); as c) {
        <div class="zm__head">
          <p class="zm__where">{{ t.position(index() + 1, cards().length) }}</p>
          <button type="button" class="zm__close" #closeBtn (click)="close()" [attr.aria-label]="t.zoomClose">
            {{ t.close }}<span aria-hidden="true">✕</span>
          </button>
        </div>
        <div class="zm__stage">
          @if (cards().length > 1) {
            <button type="button" class="zm__arrow" (click)="step(-1)" [attr.aria-label]="t.prevCard">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6"/></svg>
            </button>
          }
          <!-- Keyed on the card: a new card mounts afresh and fades in (the 120 ms swap). -->
          @for (s of shown(); track s.id) {
            <app-collection-card class="zm__card" [card]="s" [isNew]="isNew()(s.id)" [foil]="true" [tilt]="true" [photoWidth]="720" />
          }
          @if (cards().length > 1) {
            <button type="button" class="zm__arrow" (click)="step(1)" [attr.aria-label]="t.nextCard">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6"/></svg>
            </button>
          }
        </div>
        <p class="zm__name">{{ c.name }}</p>
        <button type="button" class="cx-btn cx-btn--light zm__share" (click)="share()">{{ t.shareCard }}</button>
        <!-- The same sheet as the book's card detail: share the image (phones), download it, copy the card's link. -->
        <app-collection-share #sheet [cards]="[shareCard()(c)]" kind="card" from="pack_zoom" [path]="cardPath(c.id)" />
      }
      <p class="cx-sr" aria-live="polite">{{ announcement() }}</p>
    </dialog>
  `,
})
export class CollectionZoomComponent implements OnDestroy {
  readonly cards = input.required<readonly CollectionCard[]>();
  readonly isNew = input<(id: string) => boolean>(() => false);
  /** The card the share sheet draws: the pack shows a group's colour, the share image keeps the card's own. */
  readonly shareCard = input<(card: CollectionCard) => CollectionCard>(card => card);
  /** "Share this card" was pressed (the funnel's pack_next_click, destination share). */
  readonly shared = output<void>();

  protected readonly t = COPY;
  protected readonly index = signal(0);
  protected readonly card = computed(() => this.cards()[this.index()] ?? null);
  protected readonly shown = computed(() => { const c = this.card(); return c ? [c] : []; });
  protected readonly announcement = signal('');
  protected readonly closing = signal(false);
  protected readonly cardPath = cardPath;

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly closeBtn = viewChild<ElementRef<HTMLElement>>('closeBtn');
  private readonly sheet = viewChild<CollectionShareComponent>('sheet');
  private readonly analytics = inject(AnalyticsService);
  private returnTo: HTMLElement | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | undefined;

  /** Opens on card `index`; focus goes back to `from` on close. */
  show(index: number, from: HTMLElement | null): void {
    clearTimeout(this.closeTimer);
    this.closing.set(false);
    this.returnTo = from;
    this.index.set(wrapIndex(index, 0, this.cards().length));
    this.announcement.set('');
    const el = this.dialog().nativeElement;
    if (!el.open) el.showModal();
    if (!this.reduced()) el.animate([{ opacity: 0, transform: 'scale(0.98)' }, { opacity: 1, transform: 'none' }], { duration: OPEN_MS, easing: 'ease-out' });
    queueMicrotask(() => this.closeBtn()?.nativeElement.focus());
  }

  close(): void {
    const el = this.dialog().nativeElement;
    if (!el.open || this.closing()) return;
    const done = () => {
      this.closing.set(false);
      el.close();
      this.returnTo?.focus({ preventScroll: true });
    };
    if (this.reduced()) return done();
    this.closing.set(true);
    this.closeTimer = setTimeout(done, CLOSE_MS);
  }

  ngOnDestroy(): void {
    clearTimeout(this.closeTimer);
  }

  protected step(by: number): void {
    const n = this.cards().length;
    if (n < 2) return;
    this.index.set(wrapIndex(this.index(), by, n));
    const c = this.card();
    if (c) this.announcement.set(COPY.zoomAnnounce(this.index() + 1, n, c.name));
  }

  /** Opens the card's share sheet (share / download the image, copy the card's link). */
  protected share(): void {
    if (!this.card()) return;
    this.shared.emit();
    this.analytics.trackEvent('share_sheet_open', { share_kind: 'card', from: 'pack_zoom' });
    this.sheet()?.open();
  }

  private reduced(): boolean {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
}
