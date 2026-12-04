import { TestBed } from '@angular/core/testing';
import { AD_NO_ANSWER_MS, AdBannerComponent } from './ad-banner.component';

describe('AdBannerComponent', () => {
  let observed: IntersectionObserverCallback[];
  let margins: (string | undefined)[];
  let originalObserver: typeof IntersectionObserver;
  let originalQueue: unknown;

  beforeEach(() => {
    observed = [];
    margins = [];
    originalObserver = window.IntersectionObserver;
    originalQueue = (window as any).adsbygoogle;
    (window as any).adsbygoogle = [];
    (window as any).IntersectionObserver = class {
      constructor(cb: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        observed.push(cb);
        margins.push(options?.rootMargin);
      }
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

  const settle = () => new Promise(resolve => setTimeout(resolve));
  const inView = (isIntersecting: boolean) => [{ isIntersecting } as IntersectionObserverEntry];

  /** Mounts the banner with its top at `top` px and requests the ad. */
  const mount = (top: number) => {
    const fixture = TestBed.createComponent(AdBannerComponent);
    const el: HTMLElement = fixture.nativeElement;
    el.style.cssText = `position: absolute; left: 0; top: ${top}px;`;
    document.body.appendChild(el);
    fixture.detectChanges();
    observed[0](inView(true), {} as IntersectionObserver);
    const answer = async (status: string) => {
      el.querySelector('ins')!.setAttribute('data-ad-status', status);
      await settle();
      fixture.detectChanges();
    };
    return { fixture, el, ad: el.querySelector<HTMLElement>('.ad')!, answer };
  };

  it('reserves a fixed box and asks for exactly that size', () => {
    const { el } = mount(0);
    expect(el.querySelector<HTMLElement>('.ad-slot')!.offsetHeight).toBe(280);
    expect(el.querySelector('ins')!.hasAttribute('data-ad-format')).toBeFalse();
    el.remove();
  });

  it('keeps the box when the slot is filled', async () => {
    const { el, ad, answer } = mount(0);
    await answer('filled');
    expect(ad.style.display).toBe('');
    expect(ad.style.visibility).toBe('');
    expect(el.offsetHeight).toBeGreaterThan(280);
    el.remove();
  });

  for (const status of ['unfilled', 'unfill-optimized']) {
    it(`collapses a slot below the viewport when it comes back ${status}`, async () => {
      const { el, ad, answer } = mount(window.innerHeight + 500);
      await answer(status);
      expect(ad.style.display).toBe('none');
      expect(el.offsetHeight).toBe(0);
      el.remove();
    });

    it(`hides an on-screen ${status} slot without moving anything, then collapses it once it is below the viewport`, async () => {
      const { fixture, el, ad, answer } = mount(0);
      const height = el.offsetHeight;
      await answer(status);
      expect(ad.style.visibility).toBe('hidden');
      expect(el.offsetHeight).toBe(height);

      observed[1](inView(true), {} as IntersectionObserver);
      fixture.detectChanges();
      expect(el.offsetHeight).toBe(height);

      // The observer's root must reach above the viewport, so a slot the reader
      // scrolled past still counts as inside: collapsing it there makes the page jump.
      expect(margins[1]).toMatch(/^\d{6,}px 0px 0px 0px$/);

      observed[1](inView(false), {} as IntersectionObserver);
      fixture.detectChanges();
      expect(ad.style.display).toBe('none');
      expect(el.offsetHeight).toBe(0);
      el.remove();
    });
  }

  it('collapses a slot the loader never answers (blocked script)', () => {
    jasmine.clock().install();
    try {
      const { fixture, el, ad } = mount(window.innerHeight + 500);
      jasmine.clock().tick(AD_NO_ANSWER_MS - 1);
      fixture.detectChanges();
      expect(ad.style.display).toBe('');
      jasmine.clock().tick(1);
      fixture.detectChanges();
      expect(ad.style.display).toBe('none');
      el.remove();
    } finally {
      jasmine.clock().uninstall();
    }
  });
});
