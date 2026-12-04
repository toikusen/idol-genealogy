import { Component, Input, AfterViewInit, NgZone, OnDestroy, PLATFORM_ID, Inject, ElementRef } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

// How long a requested slot may stay without any data-ad-status.
export const AD_NO_ANSWER_MS = 10_000;

@Component({
  selector: 'app-ad-banner',
  standalone: true,
  // Host defaults to display:inline with no intrinsic size. Inside a flex
  // container (the side rails) that collapses the ad slot to zero width
  // before it has content, so AdSense can never measure or fill it.
  // The slot is a fixed box: AdSense is asked for exactly this size (no
  // data-ad-format, which lets it pick any height and break out to the full
  // viewport width), so filling it never moves the content around it.
  styles: `
    :host { display: block; width: 100%; }
    .ad { margin: 40px 0 24px; padding-top: 24px; text-align: center; border-top: 1px solid var(--border-subtle); contain: layout; }
    .ad-label { font-size: 11px; letter-spacing: 0.08em; color: var(--text-muted); text-transform: uppercase; margin-bottom: 8px; }
    .ad-slot { height: 280px; overflow: hidden; }
    .ad-slot ins { display: block; width: 100%; height: 280px; }
  `,
  template: `
    <div class="ad" [style.display]="state === 'collapsed' ? 'none' : null" [style.visibility]="state === 'hidden' ? 'hidden' : null">
      <div class="ad-label">廣告</div>
      <div class="ad-slot">
        <ins class="adsbygoogle"
             data-ad-client="ca-pub-8862517332076590"
             [attr.data-ad-slot]="adSlot">
        </ins>
      </div>
    </div>
  `
})
export class AdBannerComponent implements AfterViewInit, OnDestroy {
  @Input() adSlot = '4061570176';
  // A slot without an ad gives its space back, but never where that moves
  // what the reader sees: it collapses only while it is below the viewport.
  // On screen or already scrolled past it just turns invisible ('hidden') -
  // removing height above the reader makes the page jump wherever the browser
  // cannot re-anchor the scroll (Safari, or at the end of the page).
  state: 'open' | 'hidden' | 'collapsed' = 'open';
  private observer: MutationObserver | null = null;
  private intersectionObserver: IntersectionObserver | null = null;
  private leaveObserver: IntersectionObserver | null = null;
  private noAnswerTimer: number | undefined;
  private adRequested = false;

  constructor(
    @Inject(PLATFORM_ID) private platformId: object,
    private el: ElementRef,
    private zone: NgZone
  ) {}

  ngAfterViewInit() {
    if (!isPlatformBrowser(this.platformId)) return;

    const loadAd = () => this.loadAd();
    if ('IntersectionObserver' in window) {
      this.intersectionObserver = new IntersectionObserver(entries => {
        if (entries.some(entry => entry.isIntersecting)) {
          this.intersectionObserver?.disconnect();
          this.intersectionObserver = null;
          loadAd();
        }
      }, { rootMargin: '600px 0px' });
      this.intersectionObserver.observe(this.el.nativeElement);
      return;
    }

    globalThis.setTimeout(loadAd, 6000);
  }

  ngOnDestroy() {
    this.intersectionObserver?.disconnect();
    this.leaveObserver?.disconnect();
    this.observer?.disconnect();
    // Only ever set in the browser; there is no window during prerender.
    if (this.noAnswerTimer !== undefined) window.clearTimeout(this.noAnswerTimer);
  }

  private loadAd(): void {
    if (this.adRequested) return;
    this.adRequested = true;

    // The loader itself is injected by AppComponent once hydration is done;
    // pushes queued before it arrives are processed when it loads.
    try {
      ((window as any).adsbygoogle = (window as any).adsbygoogle || []).push({});
    } catch (_) {}

    const ins: HTMLElement | null = this.el.nativeElement.querySelector('ins');
    if (!ins) return;

    // AdSense writes filled, unfilled or unfill-optimized; only filled is an ad.
    this.observer = new MutationObserver(() => this.onStatus(ins.getAttribute('data-ad-status')));
    this.observer.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });

    // A blocked loader never answers at all. Outside the zone, or the pending
    // timer would hold back app stability (and with it the loader itself).
    this.noAnswerTimer = this.zone.runOutsideAngular(() => window.setTimeout(() => {
      if (!ins.hasAttribute('data-ad-status')) this.zone.run(() => this.onStatus(null));
    }, AD_NO_ANSWER_MS));
  }

  private onStatus(status: string | null): void {
    if (status === 'filled') {
      this.leaveObserver?.disconnect();
      this.state = 'open';
      return;
    }
    if (this.state !== 'open') return;

    const host: HTMLElement = this.el.nativeElement;
    if (host.getBoundingClientRect().top >= window.innerHeight || !('IntersectionObserver' in window)) {
      this.state = 'collapsed';
      return;
    }
    this.state = 'hidden';
    // The root reaches far above the viewport, so "not intersecting" means
    // exactly "below the viewport" - also after a jump straight past the slot
    // (scroll-to-top), which never crosses the visible area.
    this.leaveObserver = new IntersectionObserver(entries => {
      if (entries[entries.length - 1].isIntersecting) return;
      this.leaveObserver?.disconnect();
      if (this.state === 'hidden') this.state = 'collapsed';
    }, { rootMargin: '1000000px 0px 0px 0px' });
    this.leaveObserver.observe(host);
  }
}
