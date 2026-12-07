// IDOL-033-IMPL: before/after screenshots and hero measurements against a local `wrangler pages dev`.
// Usage: BASE=http://127.0.0.1:8793 node research/IDOL-033/impl/shots.mjs <before|after>
// Blocks ads/analytics and every non-GET except read-only get_* RPCs, so nothing is written anywhere.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const BASE = process.env.BASE ?? 'http://127.0.0.1:8793';
const tag = process.argv[2] ?? 'after';
const OUT = 'research/IDOL-033/impl/shots';
mkdirSync(OUT, { recursive: true });
const BLOCKED = /googlesyndication|doubleclick|adtrafficquality|fundingchoices|google-analytics|googletagmanager|cdn-cgi\/rum/;
const SIZES = { 1440: { width: 1440, height: 900 }, 390: { width: 390, height: 844 } };
const report = { tag, base: BASE, blocked: 0, errors: [], hero: {}, banner: {}, header: {} };

const browser = await chromium.launch({ channel: 'chrome' });
const context = async (viewport, { theme = 'light', consent = true } = {}) => {
  const mobile = viewport.width < 600;
  const ctx = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
  await ctx.addInitScript(([t, c]) => {
    try { localStorage.setItem('theme', t); if (c) localStorage.setItem('cookie_consent', 'accepted'); } catch {}
  }, [theme, consent]);
  await ctx.route('**/*', r => {
    const q = r.request();
    const readRpc = q.method() === 'POST' && /supabase\.co\/rest\/v1\/rpc\/get_/.test(q.url());
    if (BLOCKED.test(q.url()) || (q.method() !== 'GET' && q.method() !== 'HEAD' && !readRpc)) { report.blocked++; return r.abort(); }
    return r.continue();
  });
  const page = await ctx.newPage();
  page.on('console', m => {
    if (m.type() === 'error' && !/net::ERR_|Failed to load resource/.test(m.text())) report.errors.push(`${viewport.width} ${theme} ${m.text().slice(0, 160)}`);
  });
  return { ctx, page };
};
const ready = page => page.locator('.cx-cta .cx-btn--primary:not([disabled])').waitFor({ timeout: 30_000 });
const pct = (a, b) => +(a / b * 100).toFixed(1);

for (const [w, viewport] of Object.entries(SIZES)) {
  for (const theme of ['light', 'dark']) {
    const { ctx, page } = await context(viewport, { theme });
    const shot = name => page.screenshot({ path: `${OUT}/${name}-${w}-${theme}-${tag}.png` });

    await page.goto(`${BASE}/`, { waitUntil: 'networkidle' }).catch(() => {});
    await page.waitForTimeout(1500);
    await shot('home');

    await page.goto(`${BASE}/gacha`, { waitUntil: 'networkidle' }).catch(() => {});
    await ready(page);
    await page.waitForTimeout(800);
    const pack = await page.locator('.cx-hero__pack').boundingBox();
    const open = await page.locator('.cx-cta .cx-btn--primary').boundingBox();
    report.hero[`${w}-${theme}`] = {
      packH: Math.round(pack.height), packPctH: pct(pack.height, viewport.height), packPctW: pct(pack.width, viewport.width),
      openBottom: Math.round(open.y + open.height), viewportH: viewport.height,
    };
    await shot('gacha');

    // Flow: sealed → tear → flip one → results.
    await page.locator('.cx-cta .cx-btn--primary').click();
    const tear = page.getByRole('button', { name: '幫我撕開' });
    await tear.waitFor({ timeout: 15_000 });
    await page.waitForTimeout(700);
    await shot('flow-sealed');
    await tear.click();
    await page.locator('.cx-stage[data-phase="reveal"]').waitFor({ timeout: 15_000 });
    await page.waitForTimeout(1500);
    await shot('flow-torn');
    if (viewport.width < 600) await page.locator('.cx-stage__buttons .cx-btn--light').first().click();
    else await page.locator('.cx-slot').first().click();
    await page.waitForTimeout(1200);
    await shot('flow-flip');
    const all = page.getByRole('button', { name: '全部翻開' });
    for (let i = 0; i < 20 && !(await page.locator('.cx-stage[data-phase="results"]').count()); i++) {
      if (await all.isVisible() && await all.isEnabled()) await all.click().catch(() => {});
      else if (viewport.width < 600) await page.locator('.cx-stage__buttons .cx-btn--light').first().click().catch(() => {});
      await page.waitForTimeout(1500);
    }
    await page.locator('.cx-stage[data-phase="results"]').waitFor({ timeout: 30_000 });
    await page.waitForTimeout(1800);
    await shot('flow-results');
    await ctx.close();
  }
}

// First visit on phones: is the whole open button above the cookie banner?
for (const viewport of [{ width: 390, height: 844 }, { width: 375, height: 667 }, { width: 360, height: 780 }, { width: 1440, height: 900 }]) {
  const { ctx, page } = await context(viewport, { consent: false });
  await page.goto(`${BASE}/gacha`, { waitUntil: 'networkidle' }).catch(() => {});
  await ready(page);
  await page.waitForTimeout(800);
  const banner = await page.locator('.cookie-banner').boundingBox();
  const open = await page.locator('.cx-cta .cx-btn--primary').boundingBox();
  const pack = await page.locator('.cx-hero__pack').boundingBox();
  report.banner[`${viewport.width}x${viewport.height}`] = {
    bannerTop: banner ? Math.round(banner.y) : null, openBottom: Math.round(open.y + open.height),
    clear: banner ? open.y + open.height <= banner.y : open.y + open.height <= viewport.height,
    packPctH: pct(pack.height, viewport.height),
  };
  await page.screenshot({ path: `${OUT}/gacha-banner-${viewport.width}x${viewport.height}-${tag}.png` });
  await ctx.close();
}

// Header at 360 / 375: nothing past the right edge, nothing overlapping.
for (const width of [360, 375]) {
  const { ctx, page } = await context({ width, height: 800 });
  await page.goto(`${BASE}/gacha`, { waitUntil: 'networkidle' }).catch(() => {});
  await ready(page);
  const box = sel => page.locator(sel).boundingBox();
  const [brand, sound, book] = [await box('.cx-head .cx-brand'), await box('.cx-head__sound'), await box('.cx-head .cx-book')];
  report.header[width] = {
    brandRight: Math.round(brand.x + brand.width), soundLeft: Math.round(sound.x), soundRight: Math.round(sound.x + sound.width),
    bookLeft: Math.round(book.x), bookRight: Math.round(book.x + book.width),
    scrollWidth: await page.evaluate(() => document.documentElement.scrollWidth),
    ok: brand.x + brand.width <= sound.x && sound.x + sound.width <= book.x && book.x + book.width <= width,
  };
  await page.locator('.cx-head').screenshot({ path: `${OUT}/header-${width}-${tag}.png` });
  await ctx.close();
}

await browser.close();
writeFileSync(`${OUT}/measure-${tag}.json`, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
