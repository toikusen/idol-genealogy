import {
  ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, OnDestroy, signal, viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CollectionCard } from '../../core/collection-catalog';
import { AnalyticsService } from '../../core/analytics.service';
import { siteUrl } from '../../core/public-url.utils';
import { canShareFile, copyText, downloadBlob, shareImageFile } from '../../shared/share-utils';
import { COPY } from './collection.copy';
import { renderShareImage, SHARE_SIZE, ShareFormat, ShareKind } from './collection-share-image';

/**
 * Share sheet for a pack, one card, or a completed group.
 *
 * Order of preference: the system share sheet with the image file (phones);
 * otherwise save the image + open X's compose page + copy the link. Nothing
 * here claims a post was published: we can only say what we opened.
 */
@Component({
  selector: 'app-collection-share',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  styleUrl: './collection-share.component.css',
  template: `
    <!-- Keys stay in the sheet: inside the card zoom, arrows in the text box must not change the card. -->
    <dialog class="sh" #dialog aria-labelledby="sh-title" (click)="$event.target === dialog && close()" (close)="onClosed()"
            (keydown)="$event.stopPropagation()">
      <div class="sh__panel">
        <div class="sh__head">
          <h2 id="sh-title">{{ t.shareTitle }}</h2>
          <button type="button" class="sh__x" (click)="close()" [attr.aria-label]="t.close">✕</button>
        </div>
        <div class="sh__formats" role="group" [attr.aria-label]="t.shareTitle">
          <button type="button" [attr.aria-pressed]="format() === 'x'" (click)="setFormat('x')">{{ t.shareFormatX }}</button>
          <button type="button" [attr.aria-pressed]="format() === 'story'" (click)="setFormat('story')">{{ t.shareFormatStory }}</button>
        </div>
        <div class="sh__preview" [attr.data-format]="format()">
          @if (imageUrl(); as url) {
            <img [src]="url" [attr.alt]="t.shareImageAlt(kind() !== 'card')" [attr.width]="size().w" [attr.height]="size().h">
          } @else if (failed()) {
            <p>{{ t.shareFailed }} <button type="button" class="sh__link" (click)="render()">{{ t.retry }}</button></p>
          } @else {
            <p aria-live="polite">{{ t.shareGenerating }}</p>
          }
        </div>
        <label class="sh__text">
          <span>{{ t.shareText }}</span>
          <textarea rows="3" [ngModel]="text()" (ngModelChange)="text.set($event)"></textarea>
        </label>
        <p class="sh__url">{{ url() }}</p>
        <div class="sh__actions">
          @if (canShareFiles()) {
            <button type="button" class="sh__btn sh__btn--primary" [disabled]="!blob()" (click)="shareNative()">{{ t.shareNative }}</button>
          }
          <button type="button" class="sh__btn" [class.sh__btn--primary]="!canShareFiles()" [disabled]="!blob()" (click)="save()">{{ t.shareSave }}</button>
          <a class="sh__btn" [href]="xIntent()" target="_blank" rel="noopener" (click)="track('x_intent')">{{ t.shareX }}</a>
          <button type="button" class="sh__btn" (click)="copy()">{{ t.shareCopy }}</button>
        </div>
        <p class="sh__hint">{{ t.shareXHint }}</p>
        <p class="sh__status" aria-live="polite">{{ status() }}</p>
      </div>
    </dialog>
  `,
})
export class CollectionShareComponent implements OnDestroy {
  readonly cards = input.required<readonly CollectionCard[]>();
  readonly kind = input<ShareKind>('pack');
  /** Printed on the image (group name for a completed group). */
  readonly title = input<string | undefined>(undefined);
  /** Site path the shared link opens, e.g. /gacha?group=… */
  readonly path = input('/gacha');
  /** Where the sheet was opened (e.g. pack_zoom), carried on its share events. */
  readonly from = input<string | undefined>(undefined);

  protected readonly t = COPY;
  protected readonly format = signal<ShareFormat>('x');
  protected readonly size = computed(() => SHARE_SIZE[this.format()]);
  protected readonly blob = signal<Blob | null>(null);
  protected readonly imageUrl = signal<string | null>(null);
  protected readonly failed = signal(false);
  protected readonly status = signal('');
  protected readonly text = signal('');
  protected readonly url = computed(() => siteUrl(this.path()));
  protected readonly xIntent = computed(() =>
    `https://x.com/intent/post?text=${encodeURIComponent(this.text())}&url=${encodeURIComponent(this.url())}`);
  protected readonly canShareFiles = signal(false);

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly analytics = inject(AnalyticsService);
  private renderId = 0;

  open(): void {
    this.text.set(`${COPY.shareDefault(this.kind() !== 'card')}\n${COPY.shareTags}`);
    this.status.set('');
    this.canShareFiles.set(canShareFile(new File([new Uint8Array(1)], 'probe.png', { type: 'image/png' })));
    this.dialog().nativeElement.showModal();
    void this.render();
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  ngOnDestroy(): void {
    this.dropImage();
  }

  protected setFormat(format: ShareFormat): void {
    if (format === this.format()) return;
    this.format.set(format);
    void this.render();
  }

  /** Renders the current format; a slower, older render can't overwrite a newer one. */
  protected async render(): Promise<void> {
    const id = ++this.renderId;
    this.dropImage();
    this.failed.set(false);
    try {
      const blob = await renderShareImage({ format: this.format(), kind: this.kind(), cards: this.cards(), title: this.title() });
      if (id !== this.renderId) return;
      this.blob.set(blob);
      this.imageUrl.set(URL.createObjectURL(blob));
      this.analytics.trackEvent('share_image_generate', this.params({ ok: true }));
    } catch {
      if (id !== this.renderId) return;
      this.failed.set(true);
      this.analytics.trackEvent('share_image_generate', this.params({ ok: false }));
    }
  }

  /** The image alone: a link beside it pasted as a second picture from macOS 「拷貝」 (IDOL-042). */
  protected async shareNative(): Promise<void> {
    const file = this.file();
    if (!file) return;
    this.track('web_share');
    const result = await shareImageFile(file);
    if (result === 'shared') this.status.set(COPY.shareNativeDone);
    if (result === 'failed') this.save();
  }

  protected save(): void {
    const url = this.imageUrl();
    if (!url) return;
    this.track('save_image');
    downloadBlob(url, this.fileName());
    this.status.set(COPY.shareSaved);
  }

  protected async copy(): Promise<void> {
    this.track('copy_link');
    this.status.set((await copyText(this.url())) ? COPY.shareCopied : COPY.shareCopyFailed);
  }

  protected track(method: string): void {
    this.analytics.trackEvent('share_click', this.params({ share_method: method }));
  }

  private params(extra: Record<string, string | boolean>): Record<string, string | boolean> {
    const from = this.from();
    return { share_kind: this.kind(), share_format: this.format(), ...extra, ...(from ? { from } : {}) };
  }

  protected onClosed(): void {
    this.renderId++;
    this.dropImage();
  }

  private file(): File | null {
    const blob = this.blob();
    return blob ? new File([blob], this.fileName(), { type: 'image/png' }) : null;
  }

  private fileName(): string {
    return shareFileName(this.kind(), this.format(), this.cards());
  }

  private dropImage(): void {
    const url = this.imageUrl();
    if (url) URL.revokeObjectURL(url);
    this.imageUrl.set(null);
    this.blob.set(null);
  }
}

/** e.g. idolmaps-card-<card id>-story.png; packs and groups keep the kind only. */
export function shareFileName(kind: ShareKind, format: ShareFormat, cards: readonly CollectionCard[]): string {
  const id = kind === 'card' && cards[0] ? `-${cards[0].id}` : '';
  return `idolmaps-${kind}${id}-${format}.png`;
}
