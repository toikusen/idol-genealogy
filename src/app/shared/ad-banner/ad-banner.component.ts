import { Component, Input, AfterViewInit, OnDestroy, PLATFORM_ID, Inject, ElementRef } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';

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
    <div class="ad" [style.visibility]="visible ? 'visible' : 'hidden'">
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
  // An unfilled slot is hidden but keeps its box: collapsing it would pull
  // up everything below it while the visitor is reading.
  visible = true;
  private observer: MutationObserver | null = null;
  private intersectionObserver: IntersectionObserver | null = null;
  private adRequested = false;

  constructor(
    @Inject(PLATFORM_ID) private platformId: object,
    private el: ElementRef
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
    this.observer?.disconnect();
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

    this.observer = new MutationObserver(() => {
      const status = ins.getAttribute('data-ad-status');
      if (status === 'filled') {
        this.visible = true;
        this.observer?.disconnect();
      } else if (status === 'unfilled') {
        this.visible = false;
        this.observer?.disconnect();
      }
    });

    this.observer.observe(ins, { attributes: true, attributeFilter: ['data-ad-status'] });
  }
}
