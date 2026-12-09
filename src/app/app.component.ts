import { ApplicationRef, Component, computed, DestroyRef, inject, Injector, NgZone, PLATFORM_ID, signal } from '@angular/core';
import { RouterOutlet, RouterLink, Router, NavigationEnd, NavigationStart, NavigationCancel, NavigationError } from '@angular/router';
import { AsyncPipe, DOCUMENT, isPlatformBrowser } from '@angular/common';
import { BehaviorSubject, fromEvent, map, distinctUntilChanged } from 'rxjs';
import { filter } from 'rxjs/operators';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type { Session } from '@supabase/supabase-js';
import type { SupabaseService } from './core/supabase.service';
import { AnalyticsService } from './core/analytics.service';
import { CookieBannerComponent } from './shared/cookie-banner/cookie-banner.component';
import { PwaInstallPromptComponent } from './shared/pwa-install-prompt/pwa-install-prompt.component';
import { PushOptInPromptComponent } from './shared/push-opt-in-prompt/push-opt-in-prompt.component';
import { AdBannerComponent } from './shared/ad-banner/ad-banner.component';
import { ThemeService } from './core/theme.service';
import type { ProposalNoticeService } from './core/proposal-notice.service';
import { SwUpdate, VersionReadyEvent } from '@angular/service-worker';

// Long-form prose routes where AdSense ad intent links/chips are welcome.
// Everywhere else keeps the google-anno-skip class that index.html ships with,
// so chips can't inject buttons into card grids, tables or data headings.
export const AD_INTENT_ROUTES = /^\/(guide|learn\/[^/?#]+)(?:[?#]|$)/;

// Ads must still load if something keeps the app from ever becoming stable.
export const ADSENSE_FALLBACK_MS = 5000;

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, AsyncPipe, CookieBannerComponent, PwaInstallPromptComponent, PushOptInPromptComponent, AdBannerComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent {
  private readonly sessionSubject = new BehaviorSubject<Session | null>(null);
  private readonly isAdminSubject = new BehaviorSubject(false);
  private readonly isStaffSubject = new BehaviorSubject(false);
  readonly session$ = this.sessionSubject.asObservable();
  readonly isAdmin$ = this.isAdminSubject.asObservable();
  readonly isStaff$ = this.isStaffSubject.asObservable();
  readonly showScrollTop = signal(false);
  readonly isNavigating = signal(false);
  readonly authReady = signal(false);
  readonly navigationComplete = signal(false);
  readonly showLoginPill = signal(false);
  readonly updateAvailable = signal(false);
  readonly isMobileViewport = signal(false);
  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);
  private readonly zone = inject(NgZone);
  private readonly appRef = inject(ApplicationRef);
  private readonly doc = inject(DOCUMENT);
  // loadAuthChrome resolves a dynamic import before touching the injector, so
  // the component can be torn down in between — reading it then throws NG0205.
  // The AdSense loader waits on stability and must not land after teardown either.
  private destroyed = false;
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private authChromePromise: Promise<void> | null = null;
  private supabase: SupabaseService | null = null;
  private readonly notices = signal<ProposalNoticeService | null>(null);
  /** Unread review results for the bell above the user pill; 0 hides it. */
  readonly noticeCount = computed(() => this.notices()?.count() ?? 0);

  constructor(
    readonly router: Router,
    analytics: AnalyticsService,
    readonly themeService: ThemeService,
  ) {
    router.events.pipe(takeUntilDestroyed()).subscribe(e => {
      if (e instanceof NavigationStart) {
        this.isNavigating.set(true);
      } else if (e instanceof NavigationEnd || e instanceof NavigationCancel || e instanceof NavigationError) {
        if (e instanceof NavigationEnd) {
          const url = (e as NavigationEnd).urlAfterRedirects;
          analytics.trackPageView(url);
          this.doc.body.classList.toggle('google-anno-skip', !AD_INTENT_ROUTES.test(url));
          if (!this.navigationComplete()) {
            this.navigationComplete.set(true);
            if (this.isBrowser) this.scheduleAdSenseLoader();
          }
        }
        this.isNavigating.set(false);
      }
    });

    this.destroyRef.onDestroy(() => { this.destroyed = true; });

    if (this.isBrowser) {
      fromEvent(window, 'scroll').pipe(
        takeUntilDestroyed(),
        map(() => window.scrollY > 300),
        distinctUntilChanged(),
      ).subscribe(show => this.showScrollTop.set(show));

      // Ad placements that don't apply to the current viewport must be removed
      // from the DOM entirely (not just CSS-hidden) — adsbygoogle.push() claims
      // the next unclaimed <ins> in document order regardless of which slot
      // triggered it, so a hidden zero-width <ins> earlier in the DOM silently
      // swallows the push meant for a later, actually-visible slot.
      const mobileQuery = window.matchMedia('(max-width: 767px)');
      this.isMobileViewport.set(mobileQuery.matches);
      const onMobileChange = (e: MediaQueryListEvent) => this.isMobileViewport.set(e.matches);
      mobileQuery.addEventListener('change', onMobileChange);
      this.destroyRef.onDestroy(() => {
        mobileQuery.removeEventListener('change', onMobileChange);
      });

      const swUpdate = this.swUpdate;
      if (swUpdate?.isEnabled) {
        swUpdate.versionUpdates.pipe(
          takeUntilDestroyed(this.destroyRef),
          filter((evt): evt is VersionReadyEvent => evt.type === 'VERSION_READY'),
        ).subscribe(() => this.updateAvailable.set(true));

        void swUpdate.checkForUpdate().catch(() => {});
        // A periodic timer inside the Angular zone is a macrotask that never
        // completes, so ApplicationRef.whenStable() would never resolve and
        // hydration would never clean up unclaimed server DOM.
        const updateCheckId = this.zone.runOutsideAngular(() => window.setInterval(() => {
          void swUpdate.checkForUpdate().catch(() => {});
        }, 30 * 60 * 1000));
        this.destroyRef.onDestroy(() => window.clearInterval(updateCheckId));
      }

      this.scheduleAuthChromeLoad();
    } else {
      this.authReady.set(true);
    }
  }

  get isAdminRoute(): boolean {
    return this.router.url.startsWith('/admin');
  }

  get isGachaRoute(): boolean {
    return this.router.url.startsWith('/gacha');
  }

  get isFavoritesRoute(): boolean {
    return this.router.url.startsWith('/my-favorites');
  }

  get showGlobalAds(): boolean {
    // Skip rendering on the server: these placements depend on the client's
    // viewport width, and rendering a default on the server would cause a
    // hydration mismatch once the client corrects it.
    // Wait for first NavigationEnd so the page content is already in the DOM
    // before the ad slot renders — prevents CLS on initial load.
    return this.isBrowser && this.navigationComplete() && !this.isAdminRoute && !this.router.url.startsWith('/login');
  }

  // AdSense Auto ads inserts nodes into the prerendered DOM. If that lands
  // before the route component hydrates, Angular's sibling walk claims the
  // wrong nodes and the page dies with a null deref — so the loader must not
  // be in index.html. Hydration only finishes (and drops unclaimed server
  // DOM) once the app is stable, so that is the trigger; the timeout covers
  // a page that never settles, and runs outside the zone so it is not itself
  // what keeps the app unstable.
  private scheduleAdSenseLoader(): void {
    const load = () => { if (!this.destroyed) this.injectAdSenseLoader(); };
    const fallbackId = this.zone.runOutsideAngular(() => window.setTimeout(load, ADSENSE_FALLBACK_MS));
    this.destroyRef.onDestroy(() => window.clearTimeout(fallbackId));
    void this.appRef.whenStable().then(() => {
      window.clearTimeout(fallbackId);
      load();
    });
  }

  private injectAdSenseLoader(): void {
    if (this.doc.querySelector('script[data-adsbygoogle-loader]')) return;
    const s = this.doc.createElement('script');
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.src = 'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-8862517332076590';
    s.setAttribute('data-adsbygoogle-loader', '');
    this.doc.head.appendChild(s);
  }

  signOut() {
    this.loadAuthChrome().then(() => {
      this.supabase?.signOut().then(() => this.router.navigate(['/']));
    });
  }

  scrollToTop(): void {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  applyUpdate(): void {
    document.location.reload();
  }

  private scheduleAuthChromeLoad(): void {
    const loadWhenIdle = () => {
      const win = window as Window & {
        requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number;
      };
      if (win.requestIdleCallback) {
        win.requestIdleCallback(() => void this.loadAuthChrome(), { timeout: 1500 });
      } else {
        void this.loadAuthChrome();
      }
    };

    if (document.readyState === 'complete') {
      loadWhenIdle();
      return;
    }
    window.addEventListener('load', loadWhenIdle, { once: true });
  }

  private loadAuthChrome(): Promise<void> {
    if (!this.isBrowser) return Promise.resolve();
    if (this.authChromePromise) return this.authChromePromise;

    this.authChromePromise = Promise.all([
      import('./core/supabase.service'),
      import('./core/admin-role.service'),
      import('./core/favorites.service'),
      import('./core/push-notification.service'),
      import('./core/push-opt-in.service'),
      import('./core/proposal-notice.service'),
    ]).then(([{ SupabaseService }, { AdminRoleService }, { FavoritesService }, { PushNotificationService }, { PushOptInService }, { ProposalNoticeService }]) => {
      if (this.destroyed) return;
      const supabase = this.injector.get(SupabaseService);
      const adminRole = this.injector.get(AdminRoleService);
      const favorites = this.injector.get(FavoritesService);
      const push = this.injector.get(PushNotificationService);
      const optIn = this.injector.get(PushOptInService);
      const notices = this.injector.get(ProposalNoticeService);
      this.bindNotices(notices);
      // Push endpoints expire without warning; repair the stored one on every app start so a
      // reaped row cannot silence this device forever. A reinstalled app has lost its
      // permission too, which no silent repair can restore — ask again instead.
      const repairPush = () => push.ensureSubscribed()
        .then(() => push.lostOnThisDevice())
        .then(lost => { if (lost) optIn.offer(); })
        .catch(() => {});
      this.supabase = supabase;

      supabase.authState$.pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(session => {
          this.sessionSubject.next(session);
          this.onNoticeSession(notices, session);
          if (session) {
            favorites.load(session.user.id).catch(() => {});
            void repairPush();
            this.showLoginPill.set(false);
          } else {
            favorites.reset();
            if (this.authReady()) this.showLoginPill.set(true);
          }
        });
      adminRole.isAdmin$.pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(isAdmin => this.isAdminSubject.next(isAdmin));
      adminRole.isStaff$.pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe(isStaff => this.isStaffSubject.next(isStaff));

      return supabase.getSessionOnce()
        .then(session => {
          this.sessionSubject.next(session);
          this.onNoticeSession(notices, session);
          if (session) {
            favorites.load(session.user.id).catch(() => {});
            void repairPush();
            this.showLoginPill.set(false);
          } else {
            this.showLoginPill.set(true);
          }
        })
        .catch(() => {
          this.sessionSubject.next(null);
          this.showLoginPill.set(true);
        })
        .finally(() => this.authReady.set(true));
    });

    return this.authChromePromise;
  }

  private noticeUserId: string | null = null;

  /** Shows the service's count and re-reads it whenever the tab comes back into view. */
  private bindNotices(notices: ProposalNoticeService): void {
    this.notices.set(notices);
    const onVisible = () => {
      if (this.doc.visibilityState === 'visible' && this.noticeUserId) void notices.refresh();
    };
    this.doc.addEventListener('visibilitychange', onVisible);
    this.destroyRef.onDestroy(() => this.doc.removeEventListener('visibilitychange', onVisible));
  }

  /** authState$ and getSessionOnce() both report the same sign-in; fetch once per user. */
  private onNoticeSession(notices: ProposalNoticeService, session: Session | null): void {
    const userId = session?.user.id ?? null;
    if (userId === this.noticeUserId) return;
    this.noticeUserId = userId;
    if (userId) void notices.refresh();
    else notices.reset();
  }
}
