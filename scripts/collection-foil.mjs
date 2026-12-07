// IDOL-026: the foil on the turned face, on the real opening stage. Opens one pack by hand, then reloads with
// three of its five cards forgotten and opens the same pack again (seeded draw), so NEW and owned cards turn
// side by side. Checks the four finishes, takes stills at the peak of the name's pass, and records a round.
// Ads, analytics and every write are blocked; service workers too.
// Usage: node scripts/collection-foil.mjs [baseUrl]   (default http://127.0.0.1:8792, wrangler pages dev)
// Output: docs/collection/screenshots/idol-026/ (git-ignored: real member photos).
import { chromium } from '@playwright/test';
import { mkdirSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const base = process.argv[2] ?? 'http://127.0.0.1:8792';
const out = 'docs/collection/screenshots/idol-026';
mkdirSync(out, { recursive: true });
const BLOCKED = /googlesyndication|doubleclick|googleadservices|adtrafficquality|fundingchoices|google-analytics|googletagmanager|google\.com\/g\/collect/;

const browser = await chromium.launch({ channel: 'chrome' });
const failures = [];
const check = (ok, what) => { console.log(`${ok ? '✓' : '✗'} ${what}`); if (!ok) failures.push(what); };

async function newStage(width, height, { reduced = false, video = false, touch = false } = {}) {
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 2,
    ...(touch ? { hasTouch: true, isMobile: true } : {}),
    reducedMotion: reduced ? 'reduce' : 'no-preference',
    // ngsw would claim the page and its fetches would bypass context.route.
    serviceWorkers: 'block',
    ...(video ? { recordVideo: { dir: `${out}/raw`, size: { width, height } } } : {}),
  });
  const page = await context.newPage();
  page.aborted = { ads: 0, writes: 0 };
  await context.route('**/*', route => {
    const req = route.request();
    if (BLOCKED.test(req.url())) { page.aborted.ads++; return route.abort(); }
    if (req.method() !== 'GET' && req.method() !== 'HEAD') { page.aborted.writes++; return route.abort(); }
    return route.continue();
  });
  return { context, page };
}

/** Loads /gacha, opens a pack with a fixed draw and tears it by hand (a quick open skips the NEW reveal). */
async function openByHand(page) {
  await page.goto(`${base}/gacha`);
  await page.waitForFunction(() => !document.querySelector('.cx-cta .cx-btn--primary')?.hasAttribute('disabled'), null, { timeout: 30000 });
  const consent = page.getByRole('button', { name: '我了解，繼續瀏覽' });
  if (await consent.isVisible().catch(() => false)) await consent.click();
  // The same seed on both opens: drawPack takes Math.random right after the click.
  await page.evaluate(() => { let s = 20261206; Math.random = () => (s = (s * 16807) % 2147483647) / 2147483647; });
  await page.getByRole('button', { name: /^開啟 \d 張卡包$/ }).last().click();
  await page.locator('.cx-stage[data-phase="sealed"]').waitFor({ timeout: 10000 });
  const pack = await page.locator('.cx-stage .pack').boundingBox();
  const x = pack.x + pack.width * 0.2, y = pack.y + pack.width * 0.2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + pack.width * 0.95, y + 3, { steps: 14 });
  await page.mouse.up();
  await page.locator('.cx-stage[data-phase="reveal"]').waitFor({ timeout: 10000 });
}

/** Turns every card one by one, waiting out each turn (the debut holds 500 ms more). Phones step through the solo button. */
async function turnAll(page, narrow) {
  // Taps before the row lands are dropped: wait for the backs' idle loop (none under reduced motion).
  await page.locator('.cx-cards .card[data-idle]').first().waitFor({ timeout: 5000 }).catch(() => page.waitForTimeout(2500));
  if (narrow) {
    const step = page.locator('.cx-stage__actions .cx-btn--light');
    for (let t = 0; t < 12 && await page.locator('.cx-stage[data-phase="reveal"]').count(); t++) {
      await step.click();
      await page.waitForTimeout(1500);
    }
    return;
  }
  const slots = page.locator('.cx-slot');
  for (let i = 0; i < await slots.count(); i++) {
    await slots.nth(i).click();
    await page.waitForTimeout(1500);
  }
}

/** The stamp's background-position on the first foil name, as a fraction of the pass (1 = start, 0 = end). */
const stampAt = page => page.evaluate(() => parseFloat(getComputedStyle(document.querySelector('[data-foil] .ink')).backgroundPositionX) / 100);

for (const [w, h] of [[1440, 900], [390, 844]]) {
  console.log(`— ${w}×${h}`);
  const { context, page } = await newStage(w, h, { video: true });
  await openByHand(page);
  // A fresh context: the entries are exactly this pack, in draw order.
  const owned = () => page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('idolmaps.collection')).entries));
  const drawn = await owned();
  // Forget cards 1, 3 and 5: the second open of the same pack shows them NEW and 2, 4 as owned.
  await page.evaluate(ids => {
    const doc = JSON.parse(localStorage.getItem('idolmaps.collection'));
    for (const id of ids.filter((_, k) => k % 2 === 0)) delete doc.entries[id];
    localStorage.setItem('idolmaps.collection', JSON.stringify(doc));
  }, drawn);
  await openByHand(page);
  check((await owned()).sort().join() === [...drawn].sort().join(), `the seeded second pack is the same ${drawn.length} cards`);
  const controlled = await page.evaluate(() => !!navigator.serviceWorker?.controller);
  check(!controlled && page.aborted.ads > 0,
    `no service worker, blocked ${page.aborted.ads} ad/analytics and ${page.aborted.writes} write requests`);

  const flipAt = Date.now();
  await turnAll(page, w < 700);
  await page.locator('.cx-stage[data-phase="results"]').waitFor({ timeout: 10000 });
  await page.waitForTimeout(800);
  const cards = page.locator('.cx-cards .card');
  const total = await cards.count();
  const foil = await page.locator('.cx-cards .card[data-foil]').count();
  const fresh = await page.locator('.cx-cards .new').count();
  check(foil === total, `foil on every turned card (${foil}/${total})`);
  check(fresh > 0 && fresh < total, `NEW and owned side by side (${fresh} NEW of ${total})`);

  const finishes = await page.evaluate(() => {
    const card = document.querySelector('.cx-cards .card[data-foil]');
    const s = (el, pseudo) => getComputedStyle(el, pseudo);
    const ink = s(card.querySelector('.ink')), edge = card.querySelector('.edge');
    const label = document.querySelector('.cx-cards .new');
    return {
      ink: [ink.animationName, ink.backgroundClip, ink.color].join(' / '),
      edge: [s(edge).paddingTop, s(edge, '::before').animationName].join(' / '),
      film: s(card.querySelector('.film')).maskImage,
      label: label ? [s(label).animationName, s(label).backgroundImage.slice(0, 40)].join(' / ') : '',
      delays: [...document.querySelectorAll('.cx-cards .card[data-foil] .ink')].map(el => s(el).animationDelay).join(' '),
    };
  });
  check(/stamp$/.test(finishes.ink.split(' / ')[0]) && finishes.ink.includes('text'), `name stamped: ${finishes.ink}`);
  check(finishes.edge.startsWith('1.25px') && /edge-pass$/.test(finishes.edge.split(' / ')[1]), `edge line: ${finishes.edge}`);
  check(finishes.film.includes('57%'), `film clear to 57 %: ${finishes.film}`);
  check(/label-pass$/.test(finishes.label.split(' / ')[0]) && finishes.label.includes('gradient'), `gold NEW: ${finishes.label}`);
  check(new Set(finishes.delays.split(' ')).size === total, `clocks offset along the row: ${finishes.delays}`);

  // A card with its NEW label (which sits above the card) and the edge line: 14 px around it.
  const shot = async (index, path) => {
    const b = await page.locator('.cx-cards .card').nth(index).boundingBox();
    await page.screenshot({ path, clip: { x: b.x - 14, y: b.y - 14, width: b.width + 28, height: b.height + 28 } });
  };
  // Hover low on the first (NEW) card for the film; the name's pass at three points (peak.png is mid-pass).
  const first = await cards.first().boundingBox();
  await page.mouse.move(first.x + first.width * 0.3, first.y + first.height * 0.85);
  for (const [tag, at] of [['a', 0.75], ['b', 0.5], ['c', 0.3]]) {
    for (let t = 0; t < 120 && Math.abs((await stampAt(page)) - at) > 0.04; t++) await page.waitForTimeout(15);
    await shot(0, `${out}/${w}-card-new-${tag}.png`);
  }
  await page.screenshot({ path: `${out}/${w}-row.png` });
  const ownedIndex = await page.evaluate(() => [...document.querySelectorAll('.cx-cards li')].findIndex(li => !li.querySelector('.new')));
  const ob = await cards.nth(ownedIndex).boundingBox();
  await page.mouse.move(ob.x + ob.width * 0.7, ob.y + ob.height * 0.85);
  await page.waitForTimeout(300);
  await shot(ownedIndex, `${out}/${w}-card-owned.png`);
  await page.waitForTimeout(4000);

  const vid = page.video();
  const closeAt = Date.now();
  await context.close();
  const raw = await vid.path();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-sseof', `-${(closeAt - flipAt + 300) / 1000}`, '-i', raw,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', `${out}/${w}-turn-and-foil.mp4`]);
}
rmSync(`${out}/raw`, { recursive: true, force: true });

console.log('— touch, 390×844');
{
  const { context, page } = await newStage(390, 844, { touch: true });
  await openByHand(page);
  check(page.aborted.ads > 0 && !(await page.evaluate(() => !!navigator.serviceWorker?.controller)),
    `no service worker, blocked ${page.aborted.ads} ad/analytics and ${page.aborted.writes} write requests`);
  await turnAll(page, true);
  await page.locator('.cx-stage[data-phase="results"]').waitFor({ timeout: 10000 });
  await page.waitForTimeout(600);
  const cdp = await context.newCDPSession(page);
  const finger = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
  const host = page.locator('.cx-cards app-collection-card').first();
  const film = () => host.evaluate(el => ({ glow: el.style.getPropertyValue('--glow'), gx: el.style.getPropertyValue('--gx'),
    opacity: Number(getComputedStyle(el.querySelector('.film')).opacity) }));
  const before = await film();
  const b = await host.boundingBox();
  const y = b.y + b.height * 0.8;
  // Hold and slide sideways across the card, slowly.
  await finger('touchStart', b.x + b.width * 0.15, y);
  const seen = [];
  for (let k = 1; k <= 12; k++) {
    await finger('touchMove', b.x + b.width * (0.15 + k * 0.06), y);
    await page.waitForTimeout(40);
    if (k === 4 || k === 11) seen.push(await film());
    if (k === 4) await page.screenshot({ path: `${out}/390-touch-film-a.png`, clip: { x: b.x - 14, y: b.y - 14, width: b.width + 28, height: b.height + 28 } });
  }
  await page.waitForTimeout(300);
  seen.push(await film());
  await page.screenshot({ path: `${out}/390-touch-film-b.png`, clip: { x: b.x - 14, y: b.y - 14, width: b.width + 28, height: b.height + 28 } });
  await finger('touchEnd');
  await page.waitForTimeout(500);
  const after = await film();
  await page.screenshot({ path: `${out}/390-touch-film-off.png`, clip: { x: b.x - 14, y: b.y - 14, width: b.width + 28, height: b.height + 28 } });
  const held = seen.at(-1);
  check(before.opacity === 0 && held.glow === '1' && held.opacity > 0.4,
    `a held finger lights the film: ${before.opacity} → ${held.opacity.toFixed(2)}`);
  check(parseFloat(seen[0].gx) > parseFloat(held.gx), `its colour follows the finger: --gx ${seen.map(x => x.gx).join(' → ')}`);
  check(after.glow === '' && after.opacity === 0, `it fades once the finger lifts: ${after.opacity}`);
  // Vertical page scroll still belongs to the page.
  const scrollBefore = await page.evaluate(() => document.scrollingElement.scrollTop + (document.querySelector('.cx-stage')?.scrollTop ?? 0));
  await finger('touchStart', b.x + b.width * 0.5, y);
  for (let k = 1; k <= 8; k++) { await finger('touchMove', b.x + b.width * 0.5, y - k * 30); await page.waitForTimeout(16); }
  await finger('touchEnd');
  await page.waitForTimeout(600);
  const scrollAfter = await page.evaluate(() => document.scrollingElement.scrollTop + (document.querySelector('.cx-stage')?.scrollTop ?? 0));
  check(scrollAfter > scrollBefore, `an upward drag on the card still scrolls the results: ${scrollBefore} → ${scrollAfter}`);
  check(await page.locator('dialog.zm[open]').count() === 0, 'the drags opened no card detail');

  // The close-up: tap a card for its detail, then hold and slide inside the large card (FACE3).
  const tapAt = await page.locator('.cx-cards app-collection-card').first().boundingBox();
  await finger('touchStart', tapAt.x + tapAt.width / 2, tapAt.y + tapAt.height / 2);
  await finger('touchEnd');
  await page.locator('dialog.zm[open] .zm__card .card[data-foil]').waitFor({ timeout: 5000 });
  // The close-up (IDOL-029 zoom) asks for a 720 px photo: wait for it before the first still.
  await page.waitForFunction(() => { const img = document.querySelector('dialog.zm[open] .zm__card img'); return !img || (img.complete && img.naturalWidth > 0); }, null, { timeout: 15000 });
  await page.waitForTimeout(300);
  const big = page.locator('dialog.zm[open] app-collection-card');
  const db = await big.boundingBox();
  const bigFilm = () => big.evaluate(el => ({ glow: el.style.getPropertyValue('--glow'), gx: el.style.getPropertyValue('--gx'),
    opacity: Number(getComputedStyle(el.querySelector('.film')).opacity) }));
  const clipBig = { x: db.x - 14, y: db.y - 14, width: db.width + 28, height: db.height + 28 };
  const bigBefore = await bigFilm();
  await page.screenshot({ path: `${out}/390-detail-film-off.png`, clip: clipBig });
  const dy = db.y + db.height * 0.8;
  await finger('touchStart', db.x + db.width * 0.15, dy);
  const bigSeen = [];
  for (let k = 1; k <= 12; k++) {
    await finger('touchMove', db.x + db.width * (0.15 + k * 0.06), dy);
    await page.waitForTimeout(40);
    if (k === 4) { await page.waitForTimeout(300); bigSeen.push(await bigFilm()); await page.screenshot({ path: `${out}/390-detail-film-a.png`, clip: clipBig }); }
  }
  await page.waitForTimeout(300);
  bigSeen.push(await bigFilm());
  await page.screenshot({ path: `${out}/390-detail-film-b.png`, clip: clipBig });
  await finger('touchEnd');
  await page.waitForTimeout(500);
  const bigAfter = await bigFilm();
  check(bigBefore.opacity === 0 && bigSeen.every(x => x.glow === '1' && x.opacity > 0.4),
    `the close-up's film follows a held finger: ${bigBefore.opacity} → ${bigSeen.map(x => `${x.opacity.toFixed(2)} @ ${x.gx}`).join(', ')}`);
  check(parseFloat(bigSeen[0].gx) > parseFloat(bigSeen[1].gx), 'its colour moves with the finger');
  check(bigAfter.glow === '' && bigAfter.opacity === 0, `and fades on lift: ${bigAfter.opacity}`);
  check(await page.locator('dialog.zm[open]').count() === 1, 'the slide left the close-up open');
  await context.close();
}

console.log('— reduced motion, 1440×900');
{
  const { context, page } = await newStage(1440, 900, { reduced: true });
  await openByHand(page);
  await turnAll(page, false);
  const still = await page.evaluate(() => {
    const card = document.querySelector('.cx-cards .card[data-foil]');
    const s = (el, pseudo) => getComputedStyle(el, pseudo);
    return {
      ink: s(card.querySelector('.ink')).animationName, color: s(card.querySelector('.ink')).color,
      sheen: s(card.querySelector('.sheen')).display, label: s(document.querySelector('.cx-cards .new')).animationName,
      gold: s(document.querySelector('.cx-cards .new')).backgroundImage.includes('gradient'),
    };
  });
  check(still.ink === 'none' && still.label === 'none' && still.sheen === 'none', `no loops, no light layer: ${JSON.stringify(still)}`);
  check(still.color === 'rgb(226, 191, 147)' && still.gold, 'the name and NEW keep a still gold');
  await page.screenshot({ path: `${out}/1440-reduced.png` });
  await context.close();
}

await browser.close();
console.log(failures.length ? `\n${failures.length} failed` : '\nall passed');
process.exit(failures.length ? 1 : 0);
