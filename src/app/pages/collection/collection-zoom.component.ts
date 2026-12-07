import {
  ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, OnDestroy, output, signal, viewChild,
} from '@angular/core';
import { AnalyticsService } from '../../core/analytics.service';
import { CollectionCard } from '../../core/collection-catalog';
import { siteUrl } from '../../core/public-url.utils';
import { CollectionCardComponent } from './collection-card.component';
import { renderShareImage } from './collection-share-image';
import { COPY } from './collection.copy';

/** Index `step` away from `i` in a pack of `n`, wrapping both ways (IDOL-029: the first card's previous is the last). */
export const wrapIndex = (i: number, step: number, n: number) => (n ? (((i + step) % n) + n) % n : 0);

const OPEN_MS = 180;
const CLOSE_MS = 140;
/** Longest wait for the share image; past it the share carries text and link only. */
export const PREPARE_MS = 2000;

/**
 * The pack's overview, one card large (IDOL-029 A-final-zoom): previous / next around the pack in order,
 * "share this card", close back to the card it came from. A native modal <dialog>: the page behind is inert
 * and Esc closes it.
 */
@Component({
  selector: 'app-collection-zoom',
  standalone: true,
  imports: [CollectionCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrls: ['./collection-ui.css', './collection-zoom.component.css'],
  template: `
    <dialog class="zm" #dialog [attr.aria-label]="t.zoomDialog" [class.is-closing]="closing()"
            (cancel)="$event.preventDefault(); close()" (click)="$event.target === dialog && close()"
            (keydown.arrowleft)="step(-1)" (keydown.arrowright)="step(1)">
      @if (card(); as c) {
        <div class="zm__head">
          <p class="zm__where">{{ t.packHaul }}<span aria-hidden="true">/</span>{{ t.position(index() + 1, cards().length) }}</p>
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
        <!-- aria-disabled, not disabled: a focused button keeps keyboard focus while the image renders. -->
        <button type="button" class="cx-btn cx-btn--light zm__share" (click)="share()"
                [attr.aria-disabled]="ready() ? null : 'true'">{{ ready() ? t.shareCard : t.sharePreparing }}</button>
        <p class="zm__status" role="status">{{ status() }}</p>
      }
      <p class="cx-sr" aria-live="polite">{{ announcement() }}</p>
    </dialog>
  `,
})
export class CollectionZoomComponent implements OnDestroy {
  readonly cards = input.required<readonly CollectionCard[]>();
  readonly isNew = input<(id: string) => boolean>(() => false);
  /** Site path a shared card links to: the pack it came from (sharePathFor). */
  readonly path = input('/gacha');
  /** "Share this card" was pressed (the funnel's pack_next_click, destination share). */
  readonly shared = output<void>();

  protected readonly t = COPY;
  protected readonly index = signal(0);
  protected readonly card = computed(() => this.cards()[this.index()] ?? null);
  protected readonly shown = computed(() => { const c = this.card(); return c ? [c] : []; });
  protected readonly status = signal('');
  protected readonly announcement = signal('');
  protected readonly closing = signal(false);
  /** False while the current card's share image renders (at most PREPARE_MS). */
  protected readonly ready = signal(true);

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly closeBtn = viewChild<ElementRef<HTMLElement>>('closeBtn');
  private readonly analytics = inject(AnalyticsService);
  private returnTo: HTMLElement | null = null;
  /** The current card's share image, rendered ahead so the share sheet opens inside the tap's user activation. */
  private file: { id: string; file: File } | null = null;
  private closeTimer: ReturnType<typeof setTimeout> | undefined;
  private prepareTimer: ReturnType<typeof setTimeout> | undefined;

  /** Opens on card `index`; focus goes back to `from` on close. */
  show(index: number, from: HTMLElement | null): void {
    clearTimeout(this.closeTimer);
    this.closing.set(false);
    this.returnTo = from;
    this.index.set(wrapIndex(index, 0, this.cards().length));
    this.status.set('');
    this.announcement.set('');
    const el = this.dialog().nativeElement;
    if (!el.open) el.showModal();
    if (!this.reduced()) el.animate([{ opacity: 0, transform: 'scale(0.98)' }, { opacity: 1, transform: 'none' }], { duration: OPEN_MS, easing: 'ease-out' });
    queueMicrotask(() => this.closeBtn()?.nativeElement.focus());
    this.prepare();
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
    clearTimeout(this.prepareTimer);
  }

  protected step(by: number): void {
    const n = this.cards().length;
    if (n < 2) return;
    this.index.set(wrapIndex(this.index(), by, n));
    this.status.set('');
    const c = this.card();
    if (c) this.announcement.set(COPY.zoomAnnounce(this.index() + 1, n, c.name));
    this.prepare();
  }

  /**
   * The system share sheet with the card image; text and link only where files can't be shared;
   * the link copied where there is no share sheet. Cancelling the sheet keeps the same card open.
   */
  protected async share(): Promise<void> {
    const card = this.card();
    if (!card || !this.ready()) return;
    this.shared.emit();
    const url = siteUrl(this.path());
    const text = `${COPY.shareDefault(false)}\n${COPY.shareTags}`;
    if (typeof navigator.share === 'function') {
      const file = this.file?.id === card.id ? this.file.file : null;
      const data: ShareData = file && navigator.canShare?.({ files: [file] }) ? { files: [file], text: `${text}\n${url}` } : { text, url };
      this.track(data.files ? 'web_share' : 'web_share_link');
      try {
        await navigator.share(data);
        this.status.set(COPY.shareNativeDone);
        return;
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return;
        // Any other refusal: fall through to copying the link.
      }
    }
    this.track('copy_link');
    try {
      await navigator.clipboard.writeText(url);
      this.status.set(COPY.shareCopied);
    } catch {
      this.status.set(`${COPY.shareCopyFailed}：${url}`);
    }
  }

  private prepare(): void {
    const card = this.card();
    clearTimeout(this.prepareTimer);
    if (!card || typeof navigator.share !== 'function' || this.file?.id === card.id) return this.ready.set(true);
    this.ready.set(false);
    const settle = () => {
      if (this.card()?.id !== card.id) return;
      clearTimeout(this.prepareTimer);
      this.ready.set(true);
    };
    this.prepareTimer = setTimeout(settle, PREPARE_MS);
    renderShareImage({ format: 'story', kind: 'card', cards: [card] }).then(
      blob => {
        if (this.card()?.id === card.id) this.file = { id: card.id, file: new File([blob], 'idolmaps-collection-card.png', { type: 'image/png' }) };
        settle();
      },
      settle, // no image: the share carries text and link only
    );
  }

  private track(method: string): void {
    this.analytics.trackEvent('share_click', { share_kind: 'card', share_format: 'story', share_method: method, from: 'pack_zoom' });
  }

  private reduced(): boolean {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  }
}
