import { expect, test } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

// A returning visitor's service worker answers a navigation from the old app shell, so a route added by
// the new deploy first renders the old app's 404 (IDOL-013). This drives that upgrade on a local Pages
// server. It needs two production builds, so it only runs when both are given:
//   SW_OLD_DIST=<build without /gacha> SW_NEW_DIST=dist/idol-genealogy/browser \
//   E2E_BASE_URL=http://127.0.0.1:8791 npx playwright test e2e/sw-update.spec.ts
// (docs/collection/launch.md explains how to make the old build.)
const OLD = process.env['SW_OLD_DIST'];
const NEW = process.env['SW_NEW_DIST'];
// The versioned stem the code ships now (e.g. pack-all-r4), read from source so a new art round needs no edit here.
const PACK_ALL = readFileSync('src/app/pages/collection/collection-pack.component.ts', 'utf8')
  .match(/base: \{ all: '(pack-all-r\d+)'/)![1];

async function servePages(dir: string, baseURL: string): Promise<ChildProcess> {
  const server = spawn('npx', ['wrangler', 'pages', 'dev', dir, '--port', new URL(baseURL).port,
    '--ip', '127.0.0.1', '--compatibility-date=2026-05-25'], { stdio: 'ignore', detached: true });
  for (let i = 0; i < 120; i++) {
    if (await fetch(baseURL + '/ngsw.json').then(r => r.ok, () => false)) return server;
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error(`wrangler pages dev did not start for ${dir}`);
}

async function stop(server: ChildProcess, baseURL: string): Promise<void> {
  process.kill(-server.pid!);
  for (let i = 0; i < 60; i++) {
    if (await fetch(baseURL + '/ngsw.json').then(() => false, () => true)) return;
    await new Promise(r => setTimeout(r, 500));
  }
  throw new Error('wrangler pages dev did not stop');
}

test('a visitor holding the previous service worker opens a newly added route', async ({ page, context, baseURL }) => {
  test.skip(!OLD || !NEW, 'needs SW_OLD_DIST and SW_NEW_DIST');
  test.setTimeout(240_000);
  let server = await servePages(OLD!, baseURL!);
  try {
    // First visit: the old deploy installs its service worker and caches its app shell.
    await page.goto('/');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await page.waitForTimeout(8_000); // let the worker finish prefetching the shell
    await page.close();

    await stop(server, baseURL!);
    server = await servePages(NEW!, baseURL!);

    const visit = await context.newPage();
    let loads = 0;
    visit.on('load', () => loads++);
    await visit.goto('/gacha');
    await expect(visit).not.toHaveTitle(/404/, { timeout: 30_000 });
    await expect(visit.locator('h1.cx-headline')).toBeVisible();
    // The pack picture is the new deploy's (its versioned name is in the new build, and it loaded).
    const pack = visit.locator('.cx-hero__pack .body > .art img');
    await expect.poll(() => pack.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), { timeout: 30_000 }).toBe(true);
    const packPath = new URL(await pack.evaluate((img: HTMLImageElement) => img.currentSrc)).pathname;
    expect(existsSync(join(NEW!, packPath)), `${packPath} is in the new build`).toBe(true);
    // ...and it is the current art round, not a stale picture the old worker kept.
    expect(packPath).toMatch(new RegExp(`/${PACK_ALL}(@2x)?\\.webp$`));
    test.info().annotations.push({ type: 'pack image', description: packPath });
    // No refresh loop: at most the one automatic reload, and it stays that way.
    await visit.waitForTimeout(8_000);
    expect(loads).toBeLessThanOrEqual(2);
    await expect(visit).not.toHaveTitle(/404/);

    // A real 404 stays a 404 without reloading.
    loads = 0;
    await visit.goto('/no-such-page');
    await expect(visit).toHaveTitle(/404/);
    await visit.waitForTimeout(5_000);
    expect(loads).toBe(1);

    // Offline: the worker still serves the app, and a 404 does not reload.
    await stop(server, baseURL!);
    loads = 0;
    await visit.goto('/groups');
    await expect(visit).toHaveTitle(/Idol Maps/);
    await expect(visit).not.toHaveTitle(/404/);
    await visit.goto('/no-such-page');
    await expect(visit).toHaveTitle(/404/);
    await visit.waitForTimeout(5_000);
    expect(loads).toBe(2);
  } finally {
    try { process.kill(-server.pid!); } catch { /* already stopped */ }
  }
});
