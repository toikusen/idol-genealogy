// node scripts/ad-cls.mjs <outDir> [--only=/path,/path]
// Loads every public route of idolmaps.com with real AdSense at 1440x900 and 390x844, scrolls to
// the bottom and records CLS (largest session window, as web-vitals does), the elements that
// shifted, and every ad node found. Screenshots: <device>-<name>-before.png (before ads load) and
// -after.png (full page, after). Results: <outDir>/results.json.
// AD_CLS_HOST=127.0.0.1:8792 serves idolmaps.com from a local `wrangler pages dev` instead, so
// AdSense still sees the production hostname. AD_CLS_NO_AUTO=1 hides Auto ads' in-page units in
// the test browser only, to preview the page with that format turned off in the AdSense console. Never writes app data: only Supabase GETs and
// get_* RPCs pass, every other non-GET to a non-Google host is answered locally or aborted.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STATIC_ROUTES } from './static-routes.mjs';

const outDir = process.argv[2];
if (!outDir) { console.error('usage: node scripts/ad-cls.mjs <outDir> [--only=/a,/b]'); process.exit(1); }
const only = process.argv.find(a => a.startsWith('--only='))?.slice(7).split(',');
const localHost = process.env['AD_CLS_HOST'];
const headless = process.env['AD_CLS_HEADED'] !== '1';
const WORKERS = Number(process.env['AD_CLS_WORKERS'] ?? 3);
mkdirSync(outDir, { recursive: true });

const ROUTES = [
  ...STATIC_ROUTES,
  '/member/20a2e0e1-fc4d-4ce1-a77a-4ad1916a9c26',
  '/group/75d040c1-9cfd-4bda-870a-60643f7edc1b',
  '/company/dd32298f-c06c-48e9-93a4-761ef3f60117',
  '/venue/cc0968e6-fb57-4192-a701-22ef7e78b62b',
  '/collection',
  '/collection/groups/75d040c1-9cfd-4bda-870a-60643f7edc1b',
  '/login',
  '/upload-plan',
  '/my-favorites',
  '/my-contributions',
  '/admin',
  '/no-such-page',
].filter(r => !only || only.includes(r));
const VIEWPORTS = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 } };
const GOOGLE = /(^|\.)(google\.com|google\.com\.tw|googlesyndication\.com|doubleclick\.net|googletagmanager\.com|google-analytics\.com|googleadservices\.com|gstatic\.com|adtrafficquality\.google|googleapis\.com)$/;
const nameOf = route => route === '/' ? 'home' : route.slice(1).replace(/\/[0-9a-f-]{36}/g, '').replace(/[^a-z0-9]+/gi, '-');

// Runs in the page before any script: buffers every layout shift with what moved.
const observe = () => {
  const describe = node => {
    if (!node) return '(removed)';
    const el = node.nodeType === 1 ? node : node.parentElement;
    if (!el) return '(text)';
    const parts = [];
    for (let e = el; e && e !== document.documentElement && parts.length < 4; e = e.parentElement) {
      const cls = typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
      parts.unshift(e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + cls);
    }
    return parts.join(' > ');
  };
  window.__shifts = [];
  new PerformanceObserver(list => {
    for (const e of list.getEntries()) {
      window.__shifts.push({
        t: Math.round(e.startTime), value: e.value, input: e.hadRecentInput,
        sources: (e.sources ?? []).map(s => ({
          el: describe(s.node),
          from: [s.previousRect.x, s.previousRect.y, s.previousRect.width, s.previousRect.height].map(Math.round),
          to: [s.currentRect.x, s.currentRect.y, s.currentRect.width, s.currentRect.height].map(Math.round),
        })),
      });
    }
  }).observe({ type: 'layout-shift', buffered: true });
};

const inventory = () => {
  const box = el => { const r = el.getBoundingClientRect(); return [r.x, r.y + scrollY, r.width, r.height].map(Math.round); };
  const parentOf = el => { const p = el.parentElement; return p ? p.tagName.toLowerCase() + (p.className && typeof p.className === 'string' ? '.' + p.className.trim().split(/\s+/).join('.') : '') : ''; };
  return {
    ins: [...document.querySelectorAll('ins.adsbygoogle')].map(el => ({
      slot: el.getAttribute('data-ad-slot'), status: el.getAttribute('data-ad-status'),
      anchor: el.getAttribute('data-anchor-status'), vignette: el.getAttribute('data-vignette-loaded'),
      auto: !!el.closest('.google-auto-placed'), position: getComputedStyle(el).position,
      box: box(el), parent: parentOf(el), manual: !!el.closest('app-ad-banner'),
    })),
    autoPlaced: [...document.querySelectorAll('.google-auto-placed')].map(el => ({ box: box(el), parent: parentOf(el) })),
    htmlStyle: document.documentElement.getAttribute('style'), bodyStyle: document.body.getAttribute('style'),
    bodyPadding: [getComputedStyle(document.body).paddingTop, getComputedStyle(document.body).paddingBottom],
    scrollWidth: document.documentElement.scrollWidth, innerWidth, scrollHeight: document.documentElement.scrollHeight,
    hash: location.hash,
  };
};

/** Largest session window: shifts under 1s apart, window at most 5s; input-driven shifts excluded. */
const clsOf = shifts => {
  let max = 0, sum = 0, first = 0, last = -Infinity;
  for (const s of shifts.filter(s => !s.input)) {
    if (s.t - last > 1000 || s.t - first > 5000) { sum = 0; first = s.t; }
    sum += s.value; last = s.t; max = Math.max(max, sum);
  }
  return max;
};

async function measure(browser, route, device) {
  const context = await browser.newContext({ viewport: VIEWPORTS[device], serviceWorkers: 'block', locale: 'zh-TW' });
  const blocked = [];
  await context.route(() => true, async route => {
    const req = route.request();
    const url = new URL(req.url());
    const method = req.method();
    if (localHost && url.hostname === 'idolmaps.com' && method === 'GET') {
      try {
        return await route.fulfill({ response: await route.fetch({ url: `http://${localHost}${url.pathname}${url.search}`, headers: { ...req.headers(), host: 'idolmaps.com' }, maxRedirects: 0 }) });
      } catch { return route.abort().catch(() => undefined); }
    }
    if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS' || GOOGLE.test(url.hostname)) return route.fallback();
    const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([^/?]+)/)?.[1];
    if (rpc?.startsWith('get_')) return route.fallback();
    blocked.push(`${method} ${url.hostname}${url.pathname}`);
    return rpc ? route.fulfill({ status: 200, contentType: 'application/json', body: 'null' }) : route.abort();
  });
  const page = await context.newPage();
  await page.addInitScript(observe);
  const shot = suffix => join(outDir, `${device}-${nameOf(route)}-${suffix}.png`);
  const row = { route, device, name: nameOf(route) };
  try {
    await page.goto(`https://idolmaps.com${route}`, { waitUntil: 'domcontentloaded', timeout: 45_000 });
    if (process.env['AD_CLS_NO_AUTO'] === '1') await page.addStyleTag({ content: '.google-auto-placed{display:none!important}' });
    await page.waitForTimeout(400);
    await page.screenshot({ path: shot('before') });
    await page.waitForLoadState('load').catch(() => undefined);
    await page.waitForTimeout(7000); // loader is injected once the app is stable, at most 5s in
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; ; y += 500) {
        const height = await page.evaluate(top => { scrollTo(0, top); return document.documentElement.scrollHeight; }, y);
        await page.waitForTimeout(350);
        if (y > height) break;
      }
      await page.waitForTimeout(3500);
    }
    row.finalUrl = page.url();
    row.shifts = await page.evaluate(() => window.__shifts);
    row.cls = clsOf(row.shifts);
    row.ads = await page.evaluate(inventory);
    await page.screenshot({ path: shot('after-bottom') });
    await page.evaluate(() => scrollTo(0, 0));
    await page.waitForTimeout(500);
    await page.screenshot({ path: shot('after'), fullPage: true });
  } catch (e) {
    row.error = String(e).slice(0, 300);
  }
  row.blocked = blocked;
  await context.close();
  return row;
}

const browser = await chromium.launch({ channel: 'chrome', headless });
const jobs = ROUTES.flatMap(route => Object.keys(VIEWPORTS).map(device => ({ route, device })));
const results = [];
await Promise.all(Array.from({ length: WORKERS }, async () => {
  for (let job; (job = jobs.shift());) {
    const row = await measure(browser, job.route, job.device);
    results.push(row);
    const filled = row.ads?.ins.filter(i => i.status === 'filled').length ?? 0;
    console.log(`${row.device.padEnd(7)} ${row.route.padEnd(48)} CLS ${row.error ? 'ERR ' + row.error : row.cls.toFixed(4)}  ins ${row.ads?.ins.length ?? '-'} filled ${filled} auto ${row.ads?.autoPlaced.length ?? '-'}`);
  }
}));
await browser.close();
results.sort((a, b) => a.route.localeCompare(b.route) || a.device.localeCompare(b.device));
writeFileSync(join(outDir, 'results.json'), JSON.stringify(results, null, 1));
