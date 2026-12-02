import { ApplicationConfig, ErrorHandler, inject, Injectable, isDevMode, NgZone } from '@angular/core';
import { BrowserPlatformLocation, PlatformLocation } from '@angular/common';
import { provideRouter, withInMemoryScrolling } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { routes } from './app.routes';
import { provideClientHydration } from '@angular/platform-browser';
import { provideServiceWorker } from '@angular/service-worker';

const isBrowser = typeof window !== 'undefined';

class ChunkErrorHandler implements ErrorHandler {
  handleError(error: unknown): void {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('Failed to fetch dynamically imported module') ||
        msg.includes('Importing a module script failed')) {
      window.location.reload();
      return;
    }
    console.error(error);
  }
}

/**
 * gtag.js wraps history.pushState/replaceState and schedules its timers in
 * whatever zone the router called them from. Inside the Angular zone those
 * timers hold ApplicationRef.whenStable() back for seconds after every
 * navigation, so the history calls are made outside it.
 */
@Injectable()
export class OutsideZonePlatformLocation extends BrowserPlatformLocation {
  private readonly zone = inject(NgZone);

  override pushState(state: unknown, title: string, url: string): void {
    this.zone.runOutsideAngular(() => super.pushState(state, title, url));
  }

  override replaceState(state: unknown, title: string, url: string): void {
    this.zone.runOutsideAngular(() => super.replaceState(state, title, url));
  }
}

export const appConfig: ApplicationConfig = {
  providers: [
    { provide: ErrorHandler, useClass: ChunkErrorHandler },
    provideRouter(routes, withInMemoryScrolling({ scrollPositionRestoration: 'top' })),
    provideHttpClient(),
    provideClientHydration(),
    ...(isBrowser
      ? [{ provide: PlatformLocation, useClass: OutsideZonePlatformLocation },
         provideServiceWorker('ngsw-worker.js', { enabled: !isDevMode(), registrationStrategy: 'registerImmediately' })]
      : []),
  ]
};
