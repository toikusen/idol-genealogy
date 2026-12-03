import { Component, OnInit, PLATFORM_ID, inject } from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import { SeoService } from '../../core/seo.service';
import { SwUpdate } from '@angular/service-worker';
import { siteUrl } from '../../core/public-url.utils';

@Component({
  selector: 'app-not-found',
  standalone: true,
  imports: [CommonModule, RouterLink],
  templateUrl: './not-found.component.html',
})
export class NotFoundComponent implements OnInit {
  constructor(private seo: SeoService) {}

  private readonly isBrowser = isPlatformBrowser(inject(PLATFORM_ID));
  private readonly swUpdate = inject(SwUpdate, { optional: true });

  ngOnInit() {
    if (this.isBrowser && !recoverStaticPage(window)) void reloadOntoNewVersion(this.swUpdate, window);
    this.seo.setPage(
      '404 找不到頁面 | Idol Maps',
      '很抱歉，您要找的頁面不存在或已被移除。',
      siteUrl('/404')
    );
    this.seo.setRobotsNoIndex(true);
  }
}

/**
 * /view is a static page outside this app. Landing here on it means a service worker from before /view
 * existed served the app shell (seen in in-app browsers that kept an old copy): drop it and reload once.
 */
export function recoverStaticPage(w: Pick<Window, 'location' | 'sessionStorage' | 'navigator'>): boolean {
  if (!/^\/view(\/|$)/.test(w.location.pathname)) return false;
  try {
    if (w.sessionStorage.getItem('swRecover')) return false;
    w.sessionStorage.setItem('swRecover', '1');
  } catch { return false; }
  const sw = w.navigator.serviceWorker;
  const regs = sw ? sw.getRegistrations() : Promise.resolve([] as readonly ServiceWorkerRegistration[]);
  regs.then(rs => Promise.all(rs.map(r => r.unregister()))).finally(() => w.location.reload());
  return true;
}

const STALE_RELOAD_KEY = 'swStaleReload';
// One automatic reload per tab in this window, so nothing can turn into a refresh loop.
export const STALE_RELOAD_GUARD_MS = 60_000;

/**
 * The service worker answers a navigation from the app shell it has cached and only afterwards looks
 * for a new deploy, so the first visit to a route that deploy added is routed by the old app and lands
 * on this page. Fetch the new version, move this tab onto it and reload once; resolves true if it reloads.
 */
export async function reloadOntoNewVersion(
  sw: Pick<SwUpdate, 'isEnabled' | 'checkForUpdate' | 'activateUpdate'> | null,
  w: Pick<Window, 'location' | 'sessionStorage'>,
  now = Date.now(),
): Promise<boolean> {
  if (!sw?.isEnabled) return false;
  const path = w.location.pathname;
  try {
    if (now - Number(w.sessionStorage.getItem(STALE_RELOAD_KEY)) < STALE_RELOAD_GUARD_MS) return false;
    // Resolves false when the worker already downloaded the new version on its own, hence the ignore.
    await sw.checkForUpdate().catch(() => false);
    // The download can take a while on a slow network: a visitor who has moved on must not be reloaded.
    if (w.location.pathname !== path) return false;
    // True only when this tab was still on an older version than the worker's latest: a real 404 stays put.
    if (!(await sw.activateUpdate()) || w.location.pathname !== path) return false;
    w.sessionStorage.setItem(STALE_RELOAD_KEY, String(now));
  } catch { return false; }
  w.location.reload();
  return true;
}
