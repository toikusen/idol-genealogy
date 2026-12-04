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

  it('reserves a fixed box that an unfilled slot keeps, so nothing around it moves', async () => {
    const fixture = TestBed.createComponent(AdBannerComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    const el: HTMLElement = fixture.nativeElement;
    const ins = el.querySelector('ins')!;
    const height = el.offsetHeight;
    expect(el.querySelector<HTMLElement>('.ad-slot')!.offsetHeight).toBe(280);
    expect(ins.hasAttribute('data-ad-format')).toBeFalse();

    observed[0]([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    ins.setAttribute('data-ad-status', 'unfilled');
    await new Promise(resolve => setTimeout(resolve));
    fixture.detectChanges();

    expect(el.querySelector<HTMLElement>('.ad')!.style.visibility).toBe('hidden');
    expect(el.offsetHeight).toBe(height);
    fixture.nativeElement.remove();
  });
});
