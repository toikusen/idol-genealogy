import { ApplicationRef, Component, PendingTasks, PLATFORM_ID, Provider, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { SwUpdate } from '@angular/service-worker';
import { NEVER } from 'rxjs';
import { AD_INTENT_ROUTES, ADSENSE_FALLBACK_MS, AppComponent } from './app.component';

@Component({ template: '' })
class StubPageComponent {}

const LOADER = 'script[data-adsbygoogle-loader]';

describe('AppComponent', () => {
  let loaderSrcs: string[];

  beforeEach(async () => {
    loaderSrcs = [];
    // Record the loader but strip its src so the spec never fetches AdSense.
    const append = document.head.appendChild.bind(document.head);
    spyOn(document.head, 'appendChild').and.callFake(<T extends Node>(node: T): T => {
      if (node instanceof HTMLScriptElement && node.hasAttribute('data-adsbygoogle-loader')) {
        loaderSrcs.push(node.src);
        node.removeAttribute('src');
      }
      return append(node);
    });
  });

  afterEach(() => document.querySelectorAll(LOADER).forEach(s => s.remove()));

  function setup(platformId = 'browser', extraProviders: Provider[] = []) {
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([
          { path: 'a', component: StubPageComponent },
          { path: 'b', component: StubPageComponent },
        ]),
        { provide: PLATFORM_ID, useValue: platformId },
        ...extraProviders,
      ],
    });
    const fixture = TestBed.createComponent(AppComponent);
    const navigate = async (url: string) => {
      await TestBed.inject(Router).navigateByUrl(url);
      // The loader is injected once the application reports stable.
      await TestBed.inject(ApplicationRef).whenStable();
    };
    return { fixture, navigate };
  }

  const within = (ms: number, p: Promise<unknown>) => Promise.race([
    p.then(() => 'resolved'),
    new Promise(resolve => setTimeout(() => resolve('timed out'), ms)),
  ]);

  it('becomes stable with the update check and auth chrome running', async () => {
    const swUpdate = { isEnabled: true, versionUpdates: NEVER, checkForUpdate: () => Promise.resolve(false) };
    const { fixture } = setup('browser', [{ provide: SwUpdate, useValue: swUpdate }]);
    fixture.detectChanges();
    // Auth chrome is what brings in the Supabase client and its refresh ticker.
    for (let i = 0; i < 100 && !fixture.componentInstance.authReady(); i++) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    expect(fixture.componentInstance.authReady()).toBe(true);

    expect(await within(2000, TestBed.inject(ApplicationRef).whenStable())).toBe('resolved');
  });

  it('holds the AdSense loader back until the application is stable', async () => {
    const { fixture } = setup();
    fixture.detectChanges();
    const done = TestBed.inject(PendingTasks).add();

    await TestBed.inject(Router).navigateByUrl('/a');
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(document.querySelector(LOADER)).toBeNull();

    done();
    await TestBed.inject(ApplicationRef).whenStable();
    expect(document.querySelectorAll(LOADER).length).toBe(1);
  });

  it('still loads AdSense after the fallback delay when the app never settles', async () => {
    const { fixture } = setup();
    fixture.detectChanges();
    const done = TestBed.inject(PendingTasks).add();
    jasmine.clock().install();
    try {
      await TestBed.inject(Router).navigateByUrl('/a');
      jasmine.clock().tick(ADSENSE_FALLBACK_MS - 1);
      expect(document.querySelector(LOADER)).toBeNull();

      jasmine.clock().tick(1);
      expect(document.querySelectorAll(LOADER).length).toBe(1);
    } finally {
      jasmine.clock().uninstall();
      done();
    }
  });

  it('should create the app', () => {
    expect(setup().fixture.componentInstance).toBeTruthy();
  });

  it('keeps the AdSense loader out of the DOM until the first navigation has rendered', async () => {
    const { fixture, navigate } = setup();
    fixture.detectChanges();
    expect(document.querySelector(LOADER)).toBeNull();

    await navigate('/a');

    expect(document.querySelectorAll(LOADER).length).toBe(1);
    expect(loaderSrcs).toEqual([
      'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8862517332076590',
    ]);
  });

  it('does not add a second loader on later navigations', async () => {
    const { navigate } = setup();
    await navigate('/a');
    await navigate('/b');
    await navigate('/a');

    expect(document.querySelectorAll(LOADER).length).toBe(1);
    expect(loaderSrcs.length).toBe(1);
  });

  it('never injects the loader when rendering on the server', async () => {
    const { navigate } = setup('server');
    await navigate('/a');

    expect(document.querySelector(LOADER)).toBeNull();
    expect(loaderSrcs).toEqual([]);
  });
});

describe('AppComponent proposal review bell (IDOL-400)', () => {
  function setup(url: string, count: number, signedIn = true) {
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([
          { path: 'a', component: StubPageComponent },
          { path: 'admin', component: StubPageComponent },
          { path: 'my-favorites', component: StubPageComponent },
        ]),
        { provide: PLATFORM_ID, useValue: 'server' },
      ],
    });
    const fixture = TestBed.createComponent(AppComponent);
    const app = fixture.componentInstance as any;
    app.notices.set({ count: signal(count) });
    app.sessionSubject.next(signedIn ? { user: { id: 'u1', user_metadata: {} } } : null);
    return { fixture, done: TestBed.inject(Router).navigateByUrl(url).then(() => fixture.detectChanges()) };
  }

  const bell = (el: HTMLElement) => el.querySelector<HTMLElement>('.notice-bell');

  it('shows the unread count above the pill, linking to /my-contributions', async () => {
    const { fixture, done } = setup('/a', 2);
    await done;
    const b = bell(fixture.nativeElement)!;
    // IDOL-388: chrome after the outlet must stay div/a/button.
    expect(b.tagName).toBe('A');
    expect(b.getAttribute('href')).toBe('/my-contributions');
    expect(b.querySelector('.notice-bell__count')!.textContent!.trim()).toBe('2');
    expect(fixture.nativeElement.querySelector('.user-pill')).not.toBeNull();
  });

  it('caps the number at 99+', async () => {
    const { fixture, done } = setup('/a', 120);
    await done;
    expect(bell(fixture.nativeElement)!.querySelector('.notice-bell__count')!.textContent!.trim()).toBe('99+');
  });

  it('is hidden when nothing is unread', async () => {
    const { fixture, done } = setup('/a', 0);
    await done;
    expect(bell(fixture.nativeElement)).toBeNull();
  });

  it('is hidden for guests', async () => {
    const { fixture, done } = setup('/a', 3, false);
    await done;
    expect(bell(fixture.nativeElement)).toBeNull();
  });

  for (const url of ['/admin', '/my-favorites']) {
    it(`is hidden on ${url}, like the pill`, async () => {
      const { fixture, done } = setup(url, 3);
      await done;
      expect(bell(fixture.nativeElement)).toBeNull();
      expect(fixture.nativeElement.querySelector('.user-pill')).toBeNull();
    });
  }
});

describe('AD_INTENT_ROUTES', () => {
  it('allows ad intents only on long-form prose routes', () => {
    for (const url of ['/guide', '/guide?ref=x', '/learn/how-to-read-idol-history']) {
      expect(AD_INTENT_ROUTES.test(url)).withContext(url).toBe(true);
    }
    for (const url of ['/', '/learn', '/members', '/member/abc', '/group/abc', '/privacy', '/admin/members']) {
      expect(AD_INTENT_ROUTES.test(url)).withContext(url).toBe(false);
    }
  });
});

// Global styles.css is loaded by the Karma build. Plain DOM, no component: only the
// "page fills the first screen" rule is under test.
describe('routed page min-height rule (IDOL-388)', () => {
  let host: HTMLElement;
  const firstAfterOutlet = (html: string): HTMLElement => {
    host = document.createElement('app-root');
    host.innerHTML = `<router-outlet></router-outlet>${html}`;
    document.body.append(host);
    return host.children[1] as HTMLElement;
  };

  afterEach(() => host.remove());

  it('hides the review bell in 顏控9選 immersive mode, like the pill', () => {
    const b = firstAfterOutlet('<a class="notice-bell">審核結果</a>');
    document.body.classList.add('sukigao-immersive');
    try {
      expect(getComputedStyle(b).display).toBe('none');
    } finally {
      document.body.classList.remove('sukigao-immersive');
    }
  });

  it('stretches the routed page to the first screen', () => {
    const page = firstAfterOutlet('<app-member-page></app-member-page>');
    expect(getComputedStyle(page).display).toBe('block');
    expect(page.getBoundingClientRect().height).toBeGreaterThanOrEqual(window.innerHeight - 1);
  });

  // Every kind of chrome that can follow the outlet before the route activates.
  for (const tag of ['div', 'a', 'button']) {
    it(`leaves a fixed <${tag}> after the outlet alone while the route has not activated yet`, () => {
      const chrome = firstAfterOutlet(`<${tag} style="position:fixed;bottom:16px;left:16px;">我的最愛</${tag}>`);
      expect(chrome.getBoundingClientRect().height).toBeLessThan(100);
    });
  }
});
