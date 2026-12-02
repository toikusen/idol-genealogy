import { TestBed } from '@angular/core/testing';
import { AdBannerComponent } from './ad-banner.component';

describe('AdBannerComponent', () => {
  let observed: IntersectionObserverCallback[];
  let originalObserver: typeof IntersectionObserver;
  let originalQueue: unknown;

  beforeEach(() => {
    observed = [];
    originalObserver = window.IntersectionObserver;
    originalQueue = (window as any).adsbygoogle;
    (window as any).adsbygoogle = [];
    (window as any).IntersectionObserver = class {
      constructor(cb: IntersectionObserverCallback) { observed.push(cb); }
      observe() {}
      disconnect() {}
    };
  });

  afterEach(() => {
    window.IntersectionObserver = originalObserver;
    (window as any).adsbygoogle = originalQueue;
  });

  it('queues an ad request when it scrolls into view but leaves the loader to AppComponent', () => {
    const fixture = TestBed.createComponent(AdBannerComponent);
    fixture.detectChanges();
    expect((window as any).adsbygoogle.length).toBe(0);

    observed[0]([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);

    expect((window as any).adsbygoogle.length).toBe(1);
    expect(document.querySelector('script[data-adsbygoogle-loader]')).toBeNull();
    expect(document.querySelector('script[src*="adsbygoogle.js"]')).toBeNull();
  });
});
