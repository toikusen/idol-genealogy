import {
  ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, OnDestroy, signal, viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CollectionCard } from '../../core/collection-catalog';
import { AnalyticsService } from '../../core/analytics.service';
import { siteUrl } from '../../core/public-url.utils';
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
    <dialog class="sh" #dialog aria-labelledby="sh-title" (click)="$event.target === dialog && close()" (close)="onClosed()">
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
    this.canShareFiles.set(supportsFileShare());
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
      this.analytics.trackEvent('share_image_generate', { share_kind: this.kind(), share_format: this.format(), ok: true });
    } catch {
      if (id !== this.renderId) return;
      this.failed.set(true);
      this.analytics.trackEvent('share_image_generate', { share_kind: this.kind(), share_format: this.format(), ok: false });
    }
  }

  protected async shareNative(): Promise<void> {
    const file = this.file();
    if (!file) return;
    this.track('web_share');
    try {
      await navigator.share({ files: [file], text: `${this.text()}\n${this.url()}` });
      this.status.set(COPY.shareNativeDone);
    } catch (e) {
      // AbortError: the person closed the sheet. Anything else: offer the manual route.
      if ((e as DOMException)?.name !== 'AbortError') this.save();
    }
  }

  protected save(): void {
    const blob = this.blob();
    if (!blob) return;
    this.track('save_image');
    const a = document.createElement('a');
    a.href = this.imageUrl()!;
    a.download = this.fileName();
    document.body.appendChild(a);
    a.click();
    a.remove();
    this.status.set(COPY.shareSaved);
  }

  protected async copy(): Promise<void> {
    this.track('copy_link');
    try {
      await navigator.clipboard.writeText(this.url());
      this.status.set(COPY.shareCopied);
    } catch {
      this.status.set(COPY.shareCopyFailed);
    }
  }

  protected track(method: string): void {
    this.analytics.trackEvent('share_click', { share_kind: this.kind(), share_format: this.format(), share_method: method });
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
    return `idolmaps-collection-${this.kind()}-${this.format()}.png`;
  }

  private dropImage(): void {
    const url = this.imageUrl();
    if (url) URL.revokeObjectURL(url);
    this.imageUrl.set(null);
    this.blob.set(null);
  }
}

function supportsFileShare(): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.canShare !== 'function') return false;
  try {
    return navigator.canShare({ files: [new File([new Uint8Array(1)], 'probe.png', { type: 'image/png' })] });
  } catch {
    return false;
  }
}
