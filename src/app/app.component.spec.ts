import { ApplicationRef, Component, PLATFORM_ID } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { AD_INTENT_ROUTES, AppComponent } from './app.component';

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

  function setup(platformId = 'browser') {
    TestBed.configureTestingModule({
      imports: [AppComponent],
      providers: [
        provideRouter([
          { path: 'a', component: StubPageComponent },
          { path: 'b', component: StubPageComponent },
        ]),
        { provide: PLATFORM_ID, useValue: platformId },
      ],
    });
    const fixture = TestBed.createComponent(AppComponent);
    const navigate = async (url: string) => {
      await TestBed.inject(Router).navigateByUrl(url);
      // The hook is queued on the component's view: refresh that view to
      // register it, then tick the application to flush render hooks.
      fixture.detectChanges();
      TestBed.inject(ApplicationRef).tick();
    };
    return { fixture, navigate };
  }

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
