// Walks the idolmaps COLLECTION flow at the QA widths and saves screenshots to
// docs/collection/screenshots/ (git-ignored: they show real member photos).
// Usage: node scripts/collection-screens.mjs [baseUrl]   (default http://localhost:4320)
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:4320';
const out = 'docs/collection/screenshots';
mkdirSync(out, { recursive: true });
const sizes = [[375, 667], [390, 844], [768, 1024], [1024, 768], [1440, 900]];
const report = [];
// Ads and analytics never leave the machine (no gacha_view or funnel events in GA); nothing is written anywhere.
const BLOCKED = /googlesyndication|doubleclick|googleadservices|adtrafficquality|fundingchoices|google-analytics|googletagmanager|google\.com\/g\/collect/;

const browser = await chromium.launch({ channel: 'chrome' });
for (const [w, h] of sizes) {
  const context = await browser.newContext({
    viewport: { width: w, height: h },
    acceptDownloads: true,
    // ngsw would claim the page and its fetches would bypass context.route.
    serviceWorkers: 'block',
  });
  const aborted = { ads: 0, writes: 0 };
  await context.route('**/*', route => {
    const req = route.request();
    if (BLOCKED.test(req.url())) { aborted.ads++; return route.abort(); }
    if (req.method() !== 'GET' && req.method() !== 'HEAD') { aborted.writes++; return route.abort(); }
    return route.continue();
  });
  const page = await context.newPage();
  const errors = [];
  // A request aborted above logs "net::ERR_FAILED"; it is counted in `aborted`, not as a page error.
  page.on('console', m => m.type() === 'error' && !m.text().includes('net::ERR_FAILED') && errors.push(m.text()));
  page.on('pageerror', e => errors.push(e.message));
  // Cumulative layout shift, collected by the page itself.
  await page.addInitScript(() => {
    window.__cls = 0;
    new PerformanceObserver(list => {
      for (const e of list.getEntries()) if (!e.hadRecentInput) window.__cls += e.value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  const shot = name => page.screenshot({ path: `${out}/p1-${w}-${name}.png` });

  await page.goto(`${base}/gacha`);
  // Dismiss the site cookie banner only after the first shot, so it shows what a first visit sees.
  const open = page.getByRole('button', { name: /^開啟 \d 張卡包$/ }).last();
  await open.waitFor({ state: 'visible' });
  await page.waitForFunction(() => !document.querySelector('.cx-cta .cx-btn--primary')?.hasAttribute('disabled'), null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await shot('1-home-first-visit');
  const covered = await page.evaluate(() => {
    const top = document.querySelector('.cookie-banner')?.getBoundingClientRect().top ?? Infinity;
    return [...document.querySelectorAll('.cx-packs .cx-chip, .cx-packs .cx-switch, .cx-cta .cx-btn')]
      .filter(e => e.getBoundingClientRect().bottom > top).map(e => e.textContent.trim());
  });
  const consent = page.getByRole('button', { name: '我了解，繼續瀏覽' });
  if (await consent.isVisible().catch(() => false)) await consent.click();
  await shot('1-home');

  await open.click();
  await page.waitForTimeout(700);
  await shot('2-opening');
  // Since IDOL-018 a pack waits sealed until it is torn; the button is the no-drag way.
  await page.getByRole('button', { name: '幫我撕開' }).click();
  await page.locator('.cx-stage[data-phase="reveal"]').waitFor({ timeout: 10000 });
  await page.waitForTimeout(900);
  await page.locator('.cx-slot').first().click();
  await page.waitForTimeout(500);
  await shot('3-reveal');
  await page.getByRole('button', { name: '全部翻開' }).click();
  await page.locator('.cx-stage[data-phase="results"]').waitFor({ timeout: 10000 });
  await page.waitForTimeout(1200);
  await shot('4-results');

  // The zoom (IDOL-029): tap a card, step once, close.
  await page.locator('.cx-slot').nth(2).click();
  await page.locator('dialog.zm[open]').waitFor({ timeout: 5000 });
  await page.waitForTimeout(600);
  await shot('5-zoom');
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(400);
  await shot('6-zoom-next');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);

  await page.locator('.cx-stage').getByRole('link', { name: '收藏冊' }).click();
  await page.locator('.bk__grid li').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await shot('7-book');
  await page.screenshot({ path: `${out}/p1-${w}-7-book-full.png`, fullPage: true });
  const groupLink = page.locator('.bk__groups a').first();
  await groupLink.click();
  await page.locator('.gp__grid li').first().waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await shot('8-group');
  await page.screenshot({ path: `${out}/p1-${w}-8-group-full.png`, fullPage: true });

  const cls = await page.evaluate(() => window.__cls);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  report.push({ width: w, errors, aborted, cls: Number(cls.toFixed(4)), horizontalScroll: overflow, coveredByCookieBanner: covered });
  await context.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 2));
