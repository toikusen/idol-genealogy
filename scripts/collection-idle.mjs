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
    ...(video ? { recordVideo: { dir: `${out}/raw`, size: { width, height } } } : {}),
  });
  await context.route('**/*', route => {
    const req = route.request();
    if (BLOCKED.test(req.url()) || (OWN.test(req.url()) && req.method() !== 'GET')) return route.abort();
    return route.continue();
  });
  const page = await context.newPage();
  page.started = Date.now(); // the video's zero, near enough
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
  return { context, page };
}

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
  const loopAt = (Date.now() - page.started) / 1000;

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

  await page.locator('.cx-slot').first().click();
  check(await page.locator('.cx-cards li').first().locator('.card').getAttribute('data-idle') === null, 'loop stops the moment the card turns');
  await page.waitForTimeout(1400);
  await page.screenshot({ path: `${out}/${w}-one-flipped.png` });
  const vid = page.video();
  await context.close();
  const raw = await vid.path();
  // Six seconds of the waiting backs, from just before the loop starts.
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String(Math.max(0, loopAt - 0.5)), '-i', raw,
    '-t', '6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', `${out}/${w}-waiting-backs.mp4`]);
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
