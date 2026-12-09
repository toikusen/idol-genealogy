import { APIRequestContext, expect, test } from '@playwright/test';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// Production-simulation check (IDOL-CI-02). Run through `pnpm run verify:prod-sim`, which builds,
// serves dist/ with `wrangler pages dev` and sets PROD_SIM_HOST / PROD_SIM_OUT. It must not write
// production data: the app reads production Supabase with the public key from environment.ts, its
// write RPCs (view counter, related-click log) are fulfilled locally, any other write is aborted.
const host = process.env['PROD_SIM_HOST'];
const outDir = process.env['PROD_SIM_OUT'] ?? 'prod-sim-results';
const SITE = 'idolmaps.com';
const MAX_HOPS = 5;

test.skip(!host, 'run through `pnpm run verify:prod-sim` (needs PROD_SIM_HOST)');

const record = (row: object) => {
  mkdirSync(outDir, { recursive: true });
  appendFileSync(join(outDir, 'results.jsonl'), JSON.stringify(row) + '\n');
};

const prerenderRoutes = (): string[] =>
  existsSync('prerender-routes.txt')
    ? readFileSync('prerender-routes.txt', 'utf8').split('\n').map(s => s.trim()).filter(Boolean)
    : [];

/**
 * GETs a path on the local Pages server as idolmaps.com and follows redirects by hand.
 * Returns the hop chain; `loop` is set when a URL repeats or the chain exceeds MAX_HOPS.
 */
async function follow(request: APIRequestContext, path: string) {
  const seen: string[] = [];
  let current = path;
  for (;;) {
    if (seen.includes(current) || seen.length > MAX_HOPS) return { status: 0, finalPath: current, chain: [...seen, current], loop: true };
    seen.push(current);
    const res = await request.get(`http://${host}${current}`, { headers: { host: SITE }, maxRedirects: 0 });
    const location = res.headers()['location'];
    if (res.status() < 300 || res.status() >= 400 || !location) {
      return { status: res.status(), finalPath: current, chain: seen, loop: false };
    }
    const next = new URL(location, `https://${SITE}${current}`);
    current = next.pathname + next.search;
  }
}

test.describe('prerender routes', () => {
  test('every prerender route answers 200 without a redirect loop', async ({ request }) => {
    test.setTimeout(30 * 60_000);
    const routes = prerenderRoutes();
    expect(routes.length, 'prerender-routes.txt (written by the build)').toBeGreaterThan(0);
    const failures: string[] = [];
    for (const path of routes) {
      const r = await follow(request, path);
      const ok = !r.loop && r.status === 200 && r.finalPath === path;
      record({ kind: 'route', path, ok, status: r.status, chain: r.chain, loop: r.loop });
      if (!ok) failures.push(`${path}: ${r.loop ? 'redirect loop' : `status ${r.status}`} via ${r.chain.join(' → ')}`);
    }
    expect(failures, `${failures.length}/${routes.length} routes failed`).toEqual([]);
  });
});

const VIEWPORTS = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } };
const firstRoute = (prefix: string) => prerenderRoutes().find(r => r.startsWith(prefix));
const CORE_PAGES = [
  { name: 'home', path: '/' },
  { name: 'member', path: firstRoute('/member/') },
  { name: 'venue', path: firstRoute('/venue/') },
  { name: 'gacha', path: '/gacha' },
];
// AdSense is not ours and its auto-ad vignette can hold a page; its blocked requests are not our errors.
const BLOCKED = /googlesyndication\.com|doubleclick\.net|adtrafficquality\.google|googletagmanager\.com|google-analytics\.com/;

const SUPABASE = /^https:\/\/[a-z0-9]+\.supabase\.co\//;
// RPCs that write (ViewCountService, the gacha pack log); answered here so nothing reaches production.
const WRITE_RPCS = ['increment_view', 'log_related_click', 'log_gacha_pack'];

/** A write that is not a known write RPC: PATCH/PUT/DELETE, or a POST to a table under /rest/v1/. */
const isWrite = (method: string, pathname: string) =>
  ['PATCH', 'PUT', 'DELETE'].includes(method) ||
  (method === 'POST' && pathname.startsWith('/rest/v1/') && !pathname.startsWith('/rest/v1/rpc/'));

for (const [device, viewport] of Object.entries(VIEWPORTS)) {
  test.describe(`core pages, ${device}`, () => {
    // The Angular service worker claims the page and its fetches bypass context.route, which would
    // let the view counter reach production; without it every request goes through the routes below.
    test.use({ viewport, serviceWorkers: 'block' });

    let errors: string[] = [];
    let intercepted: string[] = [];

    test.beforeEach(async ({ context }) => {
      errors = [];
      intercepted = [];
      await context.route(BLOCKED, route => route.abort());
      await context.route(SUPABASE, async route => {
        const request = route.request();
        const { pathname } = new URL(request.url());
        const rpc = pathname.match(/^\/rest\/v1\/rpc\/([^/?]+)/)?.[1];
        if (rpc && WRITE_RPCS.includes(rpc)) {
          intercepted.push(rpc);
          return route.fulfill({ status: 200, contentType: 'application/json', body: 'null' });
        }
        if (isWrite(request.method(), pathname)) {
          errors.push(`blocked production write: ${request.method()} ${pathname}`);
          return route.abort();
        }
        return route.fallback();
      });
      // Every idolmaps.com request (http, or https after Chrome's HSTS upgrade) goes to the local server.
      await context.route(/^https?:\/\/idolmaps\.com\//, async route => {
        const request = route.request();
        const url = new URL(request.url());
        try {
          const response = await route.fetch({
            url: `http://${host}${url.pathname}${url.search}`,
            headers: { ...request.headers(), host: SITE },
            maxRedirects: 0,
          });
          await route.fulfill({ response });
        } catch {
          await route.abort().catch(() => undefined);
        }
      });
    });

    for (const { name, path } of CORE_PAGES) {
      test(`${name} (${path ?? 'no prerendered route'})`, async ({ page }) => {
        expect(path, `a ${name} route in prerender-routes.txt`).toBeTruthy();
        page.on('pageerror', e => errors.push(`pageerror: ${e.message}`));
        page.on('console', msg => {
          if (msg.type() !== 'error') return;
          const where = msg.location().url;
          // /cdn-cgi/* (Cloudflare RUM beacon) only exists on the real edge; wrangler answers 403.
          if (BLOCKED.test(where) || where.includes('/cdn-cgi/')) return;
          errors.push(`console: ${msg.text()}${where ? ` (${where})` : ''}`);
        });
        const redirects: string[] = [];
        page.on('response', res => {
          if (res.request().isNavigationRequest() && res.status() >= 300 && res.status() < 400) redirects.push(res.url());
        });

        const screenshot = join(outDir, `${device}-${name}.png`);
        let ok = false;
        try {
          const response = await page.goto(`http://${SITE}${path}`, { waitUntil: 'load' });
          expect(response?.status(), 'HTTP status').toBe(200);
          expect(redirects.length, `redirects: ${redirects.join(' → ')}`).toBeLessThanOrEqual(1);
          await expect(page).not.toHaveTitle(/404|找不到/);
          const h1 = page.locator('h1').first();
          await expect(h1).toBeVisible({ timeout: 20_000 });
          await expect(h1).not.toHaveText(/找不到|無法載入|404/);
          await page.waitForLoadState('networkidle').catch(() => undefined);
          // Proves the write guard works: the member page counts a view, answered locally above.
          if (name === 'member') await expect.poll(() => intercepted, { timeout: 15_000 }).toContain('increment_view');
          expect(errors, 'console errors and blocked writes').toEqual([]);
          ok = true;
        } finally {
          await page.screenshot({ path: screenshot, fullPage: false }).catch(() => undefined);
          record({ kind: 'page', device, name, path, ok, screenshot, errors, intercepted });
        }
      });
    }
  });
}
