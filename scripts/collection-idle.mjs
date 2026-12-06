// IDOL-024: the face-down idle loop on the real opening stage. Tears a pack by hand, records about six
// seconds of the waiting backs, checks the loop's states and that no card touches another (or, on phones,
// the bars), then flips one card and takes a screenshot. Ads, analytics and every write are blocked.
// Usage: node scripts/collection-idle.mjs [baseUrl]   (default http://127.0.0.1:8792, wrangler pages dev)
// Output: docs/collection/screenshots/idol-024/ (git-ignored: real member photos).
import { chromium } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const base = process.argv[2] ?? 'http://127.0.0.1:8792';
const out = 'docs/collection/screenshots/idol-024';
mkdirSync(out, { recursive: true });
const BLOCKED = /googlesyndication|doubleclick|googleadservices|adtrafficquality|fundingchoices|google-analytics|googletagmanager|google\.com\/g\/collect/;
const OWN = /idolmaps|supabase/;

const browser = await chromium.launch({ channel: 'chrome' });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? '✓' : '✗'} ${what}`); if (!ok) failures.push(what); };

async function stageFor(width, height, { reduced = false, video = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    reducedMotion: reduced ? 'reduce' : 'no-preference',
    // ngsw registers immediately and claims the page: its fetches would bypass context.route.
    serviceWorkers: 'block',
    ...(video ? { recordVideo: { dir: `${out}/raw`, size: { width, height } } } : {}),
  });
  const page = await context.newPage();
  page.aborted = 0;
  await context.route('**/*', route => {
    const req = route.request();
    if (BLOCKED.test(req.url()) || (OWN.test(req.url()) && req.method() !== 'GET')) {
      page.aborted++;
      return route.abort();
    }
    return route.continue();
  });
  await page.goto(`${base}/gacha`);
  const consent = page.getByRole('button', { name: '我了解，繼續瀏覽' });
  const open = page.getByRole('button', { name: /^開啟 \d 張卡包$/ }).last();
  await page.waitForFunction(() => !document.querySelector('.cx-cta .cx-btn--primary')?.hasAttribute('disabled'), null, { timeout: 30000 });
  if (await consent.isVisible().catch(() => false)) await consent.click();
  await open.click();
  await page.locator('.cx-stage[data-phase="sealed"]').waitFor({ timeout: 10000 });
  // The tear, by hand: from (x + 0.2w, y + 0.2w), 0.95 w to the right.
  const pack = await page.locator('.cx-stage .pack').boundingBox();
  const x = pack.x + pack.width * 0.2, y = pack.y + pack.width * 0.2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + pack.width * 0.95, y + 3, { steps: 14 });
  await page.mouse.up();
  await page.locator('.cx-stage[data-phase="reveal"]').waitFor({ timeout: 10000 });
  const controlled = await page.evaluate(() => !!navigator.serviceWorker?.controller);
  check(!controlled && page.aborted > 0, `no service worker in the way, ${page.aborted} ad/analytics/write requests blocked`);
  return { context, page };
}

/** The light layer's opacity on card `index`, every frame for `ms`, with whether the card is up yet. */
const sampleLight = (page, index, ms) => page.evaluate(([index, ms]) => new Promise(resolve => {
  const card = document.querySelectorAll('.cx-cards .card')[index];
  const back = card.querySelector('.back');
  const out = [];
  const t0 = performance.now();
  const tick = now => {
    out.push({ t: now - t0, o: Number(getComputedStyle(back, '::after').opacity), up: card.classList.contains('is-up') });
    if (now - t0 < ms) requestAnimationFrame(tick); else resolve(out);
  };
  requestAnimationFrame(tick);
}), [index, ms]);
// Opacity change per ms, so a dropped frame under load does not read as a jump. The fade peaks near
// 0.0011/ms; a jump to 0.365 in one frame would be about 0.023/ms.
const maxRate = xs => xs.slice(1).reduce((m, x, k) => Math.max(m, Math.abs(x.o - xs[k].o) / Math.max(1, x.t - xs[k].t)), 0);

const idleCount = page => page.locator('.card[data-idle]').count();
const rects = page => page.evaluate(() => [...document.querySelectorAll('.cx-cards .card')]
  .map(el => el.getBoundingClientRect()).filter(r => r.width).map(r => ({ l: r.left, r: r.right, t: r.top, b: r.bottom })));
const bars = page => page.evaluate(() => ({
  top: document.querySelector('.cx-stage__bar').getBoundingClientRect().bottom,
  bottom: document.querySelector('.cx-stage__actions').getBoundingClientRect().top,
}));
const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;

for (const [w, h] of [[1440, 900], [390, 844]]) {
  console.log(`— ${w}×${h}`);
  const { context, page } = await stageFor(w, h, { video: true });
  const revealAt = Date.now();
  check(await idleCount(page) === 0, 'no loop while the row lands');
  await page.locator('.card[data-idle]').first().waitFor({ timeout: 5000 });
  const landedAfter = Date.now() - revealAt;
  const visible = (await rects(page)).length;
  const all = await page.locator('.cx-cards .card').count();
  check(await idleCount(page) === all, `loop on every face-down card once landed (${await idleCount(page)}/${all}, ${landedAfter} ms after reveal)`);
  const anim = await page.locator('.card[data-idle]').first().evaluate(el => [
    getComputedStyle(el).animationName, getComputedStyle(el.querySelector('.back'), '::after').animationName]);
  // Angular scopes keyframe names: _ngcontent-…_drift.
  check(/drift$/.test(anim[0]) && /pane$/.test(anim[1]), `animations: ${anim.join(', ')}`);
  const loopAt = Date.now();
  // The light fades in from 0, no jump (desktop: the second card, 0.72 s later; phone: the one on screen).
  const fadeIn = await sampleLight(page, w < 700 ? 0 : 1, 1500);
  check(fadeIn[0].o < 0.05 && maxRate(fadeIn) < 0.004,
    `light fades in: from ${fadeIn[0].o.toFixed(2)}, fastest change ${maxRate(fadeIn).toFixed(4)}/ms`);

  // A whole round plus the stagger, sampled every 60 ms: no card touches another or a bar.
  let worst = Infinity, barGap = Infinity;
  const { top, bottom } = await bars(page);
  for (const end = Date.now() + 3600 + 720 * 4 + 300; Date.now() < end;) {
    const rs = await rects(page);
    for (let i = 0; i < rs.length; i++) {
      for (let j = i + 1; j < rs.length; j++) {
        if (hit(rs[i], rs[j])) worst = -1;
        else worst = Math.min(worst, Math.max(rs[j].l - rs[i].r, rs[i].l - rs[j].r, rs[j].t - rs[i].b, rs[i].t - rs[j].b));
      }
      barGap = Math.min(barGap, rs[i].t - top, bottom - rs[i].b);
    }
    await page.waitForTimeout(60);
  }
  if (visible > 1) check(worst > 0, `cards never touch: closest ${worst.toFixed(1)} px`);
  check(barGap > 0, `cards clear the bars: closest ${barGap.toFixed(1)} px`);

  // First visit: every card is NEW, so the first one turns with the debut (500 ms hold, back still showing).
  const sampling = sampleLight(page, 0, 1200);
  await page.waitForTimeout(150);
  const flipAt = Date.now();
  await page.locator('.cx-slot').first().click();
  const first = page.locator('.cx-cards li').first().locator('.card');
  check(await first.getAttribute('data-idle') === null, 'loop stops the moment the card turns');
  check(await first.getAttribute('data-fx') === 'debut', 'the first card turns with the debut');
  const light = await sampling;
  const before = light.filter(x => !x.up).at(-1);
  const after = light.filter(x => x.up);
  const flash = after.slice(1).some((x, k) => x.o > after[k].o + 0.005);
  check(after.length > 0 && !flash && after.at(-1).o === 0,
    `the back's light goes out and stays out while it turns: ${before?.o.toFixed(2)} at the tap → ${after.slice(0, 1).concat(after.filter((_, k) => k % 8 === 7)).map(x => x.o.toFixed(2)).join(' → ')}`);
  await page.waitForTimeout(1400);
  await page.screenshot({ path: `${out}/${w}-one-flipped.png` });
  const vid = page.video();
  // The video starts a little after the page does: clips are placed back from its end.
  const closeAt = Date.now();
  await context.close();
  const back = at => String((closeAt - at) / 1000);
  const raw = await vid.path();
  // Six seconds of the waiting backs, from just before the loop starts.
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', `-${back(loopAt - 500)}`, '-i', raw,
    '-t', '6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', `${out}/${w}-waiting-backs.mp4`]);
  // The debut card's turn, from just before the tap.
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', `-${back(flipAt - 400)}`, '-i', raw,
    '-t', '2.4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', `${out}/${w}-debut-flip.mp4`]);
}
rmSync(`${out}/raw`, { recursive: true, force: true });

console.log('— reduced motion, 1440×900');
const { context, page } = await stageFor(1440, 900, { reduced: true });
await page.waitForTimeout(3000);
check(await idleCount(page) === 0, 'no loop under reduced motion');
const still = await page.locator('.cx-cards .card').first().evaluate(el => [
  getComputedStyle(el).animationName, getComputedStyle(el.querySelector('.back'), '::after').animationName]);
check(still.join() === 'none,none', `animations: ${still.join(', ')}`);
await context.close();

await browser.close();
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
process.exit(failures.length ? 1 : 0);
