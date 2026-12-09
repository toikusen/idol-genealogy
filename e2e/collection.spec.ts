import { expect, Page, test } from '@playwright/test';
import { environment } from '../src/environments/environment';

/** Fixed Math.random sequence (other scripts also draw from it, so packs are not reproducible across runs). */
const seedRandom = (page: Page, seed: number) => page.addInitScript(s => {
  let a = s;
  Math.random = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}, seed);

// Production-like run against `wrangler pages dev` (playwright.config.ts): every idolmaps.com request
// (http, or https after Chrome's HSTS upgrade) goes to the local Pages server with the production
// Host header, redirects included.
const hostMap = process.env['E2E_HOST_MAP'];

/** Read-only RPCs the collection pages call; any other RPC, and every non-GET, is aborted. */
// A new read-only RPC must be added here, or the e2e aborts it.
const READ_RPCS = ['get_collection_cards', 'get_sukigao_candidates'];
/** The pack log (IDOL-396) is a write: answered here, never sent to Supabase, and recorded. */
const LOG_RPC = 'log_gacha_pack';
/** Supabase requests seen this test: let through, aborted, or answered locally (pack logs). Reset before each test. */
const supabase = { allowed: [] as string[], blocked: [] as string[], logged: [] as Record<string, unknown>[] };

// Every run, with or without E2E_HOST_MAP: nothing reaches a production Supabase write, and ads and
// analytics stay out. AdSense's auto ads can also open a full-page vignette on a link tap
// (#google_vignette) and hold the navigation.
test.beforeEach(async ({ context }) => {
  supabase.allowed = [];
  supabase.blocked = [];
  supabase.logged = [];
  await context.route(/googlesyndication\.com|doubleclick\.net|adtrafficquality\.google|googletagmanager\.com|google-analytics\.com/, route => route.abort());
  await context.route(/^https:\/\/[a-z0-9]+\.supabase\.co\//, route => {
    const method = route.request().method();
    const { pathname } = new URL(route.request().url());
    const rpc = pathname.match(/^\/rest\/v1\/rpc\/([^/?]+)/)?.[1];
    if (rpc === LOG_RPC) {
      supabase.logged.push(route.request().postDataJSON());
      return route.fulfill({ status: 200, contentType: 'application/json', body: 'true' });
    }
    const read = rpc ? READ_RPCS.includes(rpc) : ['GET', 'HEAD'].includes(method);
    (read ? supabase.allowed : supabase.blocked).push(`${method} ${pathname}`);
    return read ? route.fallback() : route.abort();
  });
});

// IDOL-043: any pack can unlock a badge (a one-member group is a finished group), and its dialog sits over
// the results. Tests about something else put it away the way a player would; the badge tests watch it.
test.beforeEach(async ({ page }) => {
  if (test.info().title.includes('IDOL-043')) return;
  await page.addLocatorHandler(page.locator('dialog.cx-badge[open]'), async dialog => {
    await dialog.locator('.cx-badge__ok').click();
  }, { noWaitAfter: true });
});

if (hostMap) {
  test.beforeEach(async ({ context }) => {
    await context.route(/^https?:\/\/idolmaps\.com\//, async route => {
      const request = route.request();
      const url = new URL(request.url());
      try {
        const response = await route.fetch({
          url: `http://${hostMap}${url.pathname}${url.search}`,
          headers: { ...request.headers(), host: 'idolmaps.com' },
          maxRedirects: 0,
        });
        await route.fulfill({ response });
      } catch {
        // The page closed with this request still in flight (end of test): nothing to deliver.
        await route.abort().catch(() => undefined);
      }
    });
  });
}

const openButton = (page: Page) => page.getByRole('button', { name: /^開啟 \d 張卡包$/ }).last();
const stage = (page: Page) => page.locator('.cx-stage');
const tearButton = (page: Page) => page.getByRole('button', { name: '幫我撕開' });
const skipPackButton = (page: Page) => page.getByRole('button', { name: '跳過開包' });
const resultNames = async (page: Page) => {
  const names = (await stage(page).locator('.cx-slot').evaluateAll(els => els.map(e => e.getAttribute('aria-label') ?? '')))
    .map(label => label.replace(/^第 \d 張：/, '').replace(/，NEW$/, '').replace(/^放大/, '').replace(/，第 \d 張，共 \d 張$/, ''));
  // A label format the replaces above no longer match would leave position words in every "name".
  for (const name of names) expect(name).not.toMatch(/第|放大/);
  return names;
};
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('idolmaps.collection') ?? 'null'));
const draws = async (page: Page) => (await stored(page))?.draws.length ?? 0;
const owned = async (page: Page) => Object.keys((await stored(page))?.entries ?? {}).length;
const DESKTOP = { width: 1440, height: 900 };
/** The open rip at about 40 %, at the least: CSS px of dark gap on the pack (1440 × 900: the pack was 250 px wide when this was set, 7 px; 384 px since IDOL-035). */
const RIP_GAP_MIN = 5;

/** Opens a pack and waits for the sealed pack on stage. */
async function openSealed(page: Page) {
  await openButton(page).click();
  await expect(stage(page)).toHaveAttribute('data-phase', 'sealed', { timeout: 10_000 });
}

/**
 * Presses on the seal strip a fifth of the way in (not on the notch), drags `share` of the tear line
 * sideways (negative: to the left) with a real mouse, and lets go unless `hold`.
 */
async function dragTear(page: Page, share: number, hold = false) {
  const pack = (await stage(page).locator('.pack').boundingBox())!;
  const x = pack.x + pack.width * (share < 0 ? 0.95 : 0.2);
  const y = pack.y + pack.width * 0.2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + pack.width * 0.9 * share, y + 3, { steps: 12 });
  if (!hold) await page.mouse.up();
}

const ripScale = (page: Page) => stage(page).locator('.rip').evaluate(el => Number((el as HTMLElement).dataset['progress'] ?? 0));

/**
 * How tall the open rip looks, in CSS px: on a screenshot of the pack, the longest run of near-black pixels
 * around the tear line, in the worst of two columns inside the first 40 % of the line (a quarter and half way).
 * Reads pixels, not the DOM, so it fails if the rip stops showing on the picture.
 */
async function ripGap(page: Page): Promise<number> {
  const pack = stage(page).locator('.pack');
  const box = (await pack.boundingBox())!;
  const geo = await pack.evaluate(el => {
    const css = getComputedStyle(el);
    return { notch: parseFloat(css.getPropertyValue('--notch')), end: parseFloat(css.getPropertyValue('--end')), tear: parseFloat(css.getPropertyValue('--tear')) };
  });
  const png = (await page.screenshot({ clip: box })).toString('base64');
  return page.evaluate(async ({ png, geo, width }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${png}`;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    const px = img.width / width;
    const cqw = width / 100;
    const tearY = geo.tear * cqw;
    const runs = [0.25, 0.5].map(f => {
      const x = Math.round((geo.notch + f * 0.4 * (geo.end - geo.notch)) * cqw * px);
      const top = Math.round((tearY - 16 * cqw) * px);
      const data = ctx.getImageData(x, top, 1, Math.round(20 * cqw * px)).data;
      let best = 0;
      let run = 0;
      for (let i = 0; i < data.length; i += 4) {
        run = data[i] + data[i + 1] + data[i + 2] < 130 ? run + 1 : 0;
        best = Math.max(best, run);
      }
      return best / px;
    });
    return Math.min(...runs);
  }, { png, geo, width: box.width });
}

test.describe('desktop', () => {
  test.use({ viewport: DESKTOP });

  test('drag tear: the pack opens by hand, the cards flip, the collection grows once', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await seedRandom(page, 11);
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await openSealed(page);
    // Saved on the tap that opened it, before any tearing.
    expect(await draws(page)).toBe(1);
    await expect(stage(page).locator('.cx-sr')).toContainText('幫我撕開');
    await dragTear(page, 1.05);
    await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
    await expect(page.getByText('已翻開 0 / 5')).toBeVisible();
    await expect(stage(page).locator('.cx-slot').first()).toBeFocused({ timeout: 5_000 });
    await stage(page).locator('.cx-slot').first().click();
    await expect(page.getByText('已翻開 1 / 5')).toBeVisible();
    // One shared back for every card: the stained-glass art (IDOL-021).
    expect(await stage(page).locator('.back').nth(1).evaluate(el => getComputedStyle(el).backgroundImage)).toContain('card-back-r2.webp');
    // IDOL-037: a face-down back carries the light sweep (landing pass or the idle loop); the turned one does not.
    expect(await stage(page).locator('.back').nth(1).evaluate(el => getComputedStyle(el, '::before').animationName)).toMatch(/sweep/);
    expect(await stage(page).locator('.back').first().evaluate(el => getComputedStyle(el, '::before').animationName)).toBe('none');
    await page.getByRole('button', { name: '全部翻開' }).click();
    // While the cards turn one by one, the button waits.
    await expect(page.getByRole('button', { name: '全部翻開' })).toBeDisabled();
    await expect(stage(page)).toHaveAttribute('data-phase', 'results', { timeout: 10_000 });
    // #16 shows a title in place of the count; the NEW count is in the announcement.
    await expect(stage(page).getByRole('heading', { name: '這包抽到這 5 位' })).toBeVisible();
    // IDOL-033: no haul eyebrow above it, no arrow on the button.
    await expect(stage(page)).not.toContainText('本包收穫');
    await expect(stage(page).getByRole('link', { name: '查看收藏冊' })).toHaveText('查看收藏冊');
    await expect(stage(page).locator('.cx-sr')).toContainText('5 張新收藏');
    const first = await resultNames(page);
    expect(new Set(first).size).toBe(5);
    expect(await draws(page)).toBe(1);
    expect(await owned(page)).toBe(5);

    await page.getByRole('button', { name: '再開一包' }).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'sealed', { timeout: 10_000 });
    await skipPackButton(page).click();
    await page.getByRole('button', { name: '跳過', exact: true }).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'results');
    const doc = await stored(page);
    expect(doc.draws.length).toBe(2);
    expect(Object.values(doc.entries as Record<string, { quantity: number }>).reduce((n, e) => n + e.quantity, 0)).toBe(10);

    await page.locator('.cx-stage').getByRole('link', { name: '收藏冊' }).click();
    await expect(page).toHaveURL(/\/collection$/);
    await expect(page.locator('.bk__stats strong').first()).toHaveText(String(Object.keys(doc.entries).length), { timeout: 30_000 });
    expect(errors).toEqual([]);
  });

  test('half a tear follows the mouse and springs back; leaving mid-drag writes nothing; past 50 % it tears', async ({ page }) => {
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await openSealed(page);
    await page.waitForTimeout(300);
    const sealedGap = await ripGap(page);
    await dragTear(page, 0.4, true);
    // Held at about 40 %: the rip follows the mouse and shows as a dark gap you can see at a glance.
    expect(await ripScale(page)).toBeGreaterThan(0.35);
    expect(await ripScale(page)).toBeLessThan(0.45);
    expect(sealedGap).toBeLessThan(2);
    expect(await ripGap(page)).toBeGreaterThanOrEqual(RIP_GAP_MIN);
    // Let go short of 50 %: the rip springs shut and the pack stays sealed (the release is not a tap).
    await page.mouse.up();
    await expect.poll(() => ripScale(page)).toBe(0);
    await expect(stage(page)).toHaveAttribute('data-phase', 'sealed');

    // Leaving mid-drag loses nothing and writes nothing more.
    await dragTear(page, 0.3, true);
    await page.reload();
    await page.mouse.up();
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    expect(await draws(page)).toBe(1);
    expect(await owned(page)).toBe(5);

    // Right to left works too: 70 % of the line, let go, and the rest tears by itself.
    await openSealed(page);
    await dragTear(page, -0.7);
    await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
    expect(await draws(page)).toBe(2);
  });

  test('a tap on the pack does not tear it, it shows how; "tear it for me" does', async ({ page }) => {
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await openSealed(page);
    await expect(tearButton(page)).toBeVisible();
    await expect(skipPackButton(page)).toBeVisible();
    for (const part of ['.pack .body', '.pack .seal']) {
      await stage(page).locator(part).click({ force: true });
      // The tap shows the scored line at once, not after the 2 s idle delay (IDOL-027).
      await expect(stage(page).locator('.score')).toHaveCSS('opacity', '1', { timeout: 1000 });
      await page.waitForTimeout(600);
      await expect(stage(page)).toHaveAttribute('data-phase', 'sealed');
    }
    expect(await ripScale(page)).toBe(0);
    await expect(stage(page).locator('.pack')).toHaveClass(/is-nudged/);
    await expect(stage(page).locator('.score')).toHaveCSS('opacity', '1', { timeout: 1000 });
    await tearButton(page).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
    await expect(page.getByText('已翻開 0 / 5')).toBeVisible();
    expect(await draws(page)).toBe(1);
  });

  test('keyboard only: Tab, Enter and Space open, tear and flip', async ({ page }) => {
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await openButton(page).focus();
    await page.keyboard.press('Enter');
    await expect(stage(page)).toHaveAttribute('data-phase', 'sealed', { timeout: 10_000 });
    await expect(tearButton(page)).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(skipPackButton(page)).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Space');
    await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
    await expect(stage(page).locator('.cx-slot').first()).toBeFocused({ timeout: 5_000 });
    await page.keyboard.press('Enter');
    await expect(page.getByText('已翻開 1 / 5')).toBeVisible();
    for (let i = 1; i < 5; i++) {
      await page.keyboard.press('Tab');
      await page.keyboard.press('Space');
    }
    await expect(stage(page)).toHaveAttribute('data-phase', 'results', { timeout: 10_000 });
    await expect(stage(page).locator('.cx-sr')).toContainText('結果：');
    expect(await draws(page)).toBe(1);
  });

  test('skip and quick open go to unturned card backs, with the same cards', async ({ page }) => {
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    for (const when of ['preparing', 'sealed']) {
      const before = Object.keys((await stored(page))?.entries ?? {});
      await openButton(page).click();
      const drawn = Object.keys((await stored(page)).entries).filter(id => !before.includes(id));
      if (when === 'sealed') await expect(stage(page)).toHaveAttribute('data-phase', 'sealed', { timeout: 10_000 });
      await skipPackButton(page).click();
      await expect(stage(page)).toHaveAttribute('data-phase', 'reveal');
      await expect(page.getByText('已翻開 0 / 5')).toBeVisible();
      const shown = await stage(page).locator('.cx-slot').evaluateAll(els => els.map(e => e.getAttribute('data-card-id')));
      expect(shown.filter(id => !before.includes(id!)).sort()).toEqual(drawn.sort());
      await page.getByRole('button', { name: '跳過', exact: true }).click();
      await page.getByRole('button', { name: '回到卡包' }).click();
    }
    expect(await draws(page)).toBe(2);

    await page.getByLabel('快速開包').check();
    await openButton(page).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
    await expect(stage(page).locator('.pack')).toHaveCount(0);
    await expect(page.getByText('已翻開 0 / 5')).toBeVisible();
    expect(await draws(page)).toBe(3);
  });

  test('a double tap opens one pack and writes once', async ({ page }) => {
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await openButton(page).dblclick();
    await expect(stage(page)).toHaveAttribute('data-phase', 'sealed', { timeout: 10_000 });
    await tearButton(page).click();
    await page.getByRole('button', { name: '跳過', exact: true }).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'results');
    expect(await draws(page)).toBe(1);
    expect(await owned(page)).toBe(5);
    // IDOL-396: one log row for the pack, answered locally, the same cards and draw id as the book.
    await expect.poll(() => supabase.logged.length).toBe(1);
    const book = await stored(page);
    expect(supabase.logged[0]).toEqual(expect.objectContaining({
      p_draw_id: book.draws[0], p_pack_type: 'all', p_group_id: null, p_new_cards: 5, p_saved: true,
    }));
    expect([...(supabase.logged[0]['p_member_ids'] as string[])].sort()).toEqual(Object.keys(book.entries).sort());
    expect(supabase.logged[0]['p_browser_token']).toMatch(/^[0-9a-f-]{36}$/);
    expect(supabase.blocked).toEqual([]);
  });

  test('the pack says how many cards it opens: 5, 1 for a single, a small group its size', async ({ page }) => {
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await expect(page.locator('.cx-hero__pack .pack-count')).toHaveText('5 CARDS');
    await page.getByRole('button', { name: '單抽 1 張' }).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'sealed', { timeout: 10_000 });
    await expect(stage(page).locator('.pack-count')).toHaveText('1 CARD');
    await tearButton(page).click();
    await page.getByRole('button', { name: '跳過', exact: true }).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'results');
    await page.keyboard.press('Escape');
    await expect(stage(page)).toHaveCount(0);

    // A group with fewer than five members: the pack holds them all, and says so, on the page and on stage.
    await page.locator('.cx-packs .cx-chip').nth(1).click();
    const small = page.locator('.cx-picker li button').filter({ has: page.locator('small', { hasText: /^[1-4] 位$/ }) }).first();
    const n = Number((await small.locator('small').textContent())!.match(/\d+/)![0]);
    await small.click();
    const label = `${n} ${n === 1 ? 'CARD' : 'CARDS'}`;
    await expect(page.locator('.cx-hero__pack .pack-count')).toHaveText(label);
    await expect(openButton(page)).toHaveAccessibleName(`開啟 ${n} 張卡包`);
    await openButton(page).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'sealed', { timeout: 10_000 });
    await expect(stage(page).locator('.pack-count')).toHaveText(label);
    // Torn open, the count stays on the pouch.
    await tearButton(page).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
    expect(await owned(page)).toBeGreaterThanOrEqual(n);
  });

  test('reduced motion: the tear still waits for the player, then cuts to still card backs', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await openSealed(page);
    await dragTear(page, 0.45, true);
    // While held, the progress shows as a still slit, as easy to see; the flap holds a fixed 4° peel.
    expect(await ripScale(page)).toBeGreaterThan(0.2);
    expect(await ripGap(page)).toBeGreaterThanOrEqual(RIP_GAP_MIN);
    const tilt = await stage(page).locator('.win--lifted').evaluate(el => new DOMMatrix(getComputedStyle(el).transform).b);
    expect(tilt).toBeCloseTo(Math.tan((4 * Math.PI) / 180), 4);
    // Let go: shut at once, no spring.
    await page.mouse.up();
    expect(await ripScale(page)).toBe(0);
    await tearButton(page).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
    await expect(stage(page).locator('.cx-slot').first()).toBeFocused({ timeout: 5_000 });
    // IDOL-037: no sweep and no landing flash on the backs.
    expect(await stage(page).locator('.back').first().evaluate(el => [getComputedStyle(el, '::before').display, getComputedStyle(el.querySelector('.flash')!).display]))
      .toEqual(['none', 'none']);
    await page.keyboard.press('Enter');
    const transform = await stage(page).locator('.inner').first().evaluate(el => getComputedStyle(el).transform);
    expect(transform).toBe('none');
    await page.keyboard.press('Escape');
    await expect(stage(page)).toHaveAttribute('data-phase', 'results');
    await page.keyboard.press('Escape');
    await expect(stage(page)).toHaveCount(0);
    expect(await draws(page)).toBe(1);
  });
});

test('phone: one card at a time, swipe to the next, the fifth offers the whole pack', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/gacha');
  await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
  await openSealed(page);
  await tearButton(page).click();
  await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
  const visible = () => stage(page).locator('.cx-cards li:visible');
  await expect(visible()).toHaveCount(1);
  await expect(stage(page).locator('.cx-stage__pos')).toHaveText('1 / 5');
  const solo = stage(page).locator('.cx-stage__buttons .cx-btn--light');
  await expect(solo).toHaveText('翻開');
  await expect(solo).toBeFocused({ timeout: 5_000 });
  await solo.click();
  await expect(solo).toHaveText('下一張');
  await expect(stage(page).locator('.cx-sr')).toContainText('第 1 張：');
  await solo.click();
  await expect(stage(page).locator('.cx-stage__pos')).toHaveText('2 / 5');
  await expect(solo).toHaveText('翻開');

  // Left swipe moves on without flipping; a resize keeps the place and the flipped cards.
  const card = (await visible().first().boundingBox())!;
  await page.mouse.move(card.x + card.width * 0.8, card.y + card.height / 2);
  await page.mouse.down();
  await page.mouse.move(card.x + card.width * 0.1, card.y + card.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(stage(page).locator('.cx-stage__pos')).toHaveText('3 / 5');
  await expect(solo).toHaveText('翻開');
  // The card that had focus went off stage: focus follows to the one on screen.
  await expect(stage(page).locator('.cx-cards li.is-current .cx-slot')).toBeFocused();
  // Focus elsewhere (the skip button) stays put on a swipe.
  const skipButton = page.getByRole('button', { name: '跳過', exact: true });
  await skipButton.focus();
  await stage(page).locator('.cx-cards').evaluate(list => {
    const box = list.getBoundingClientRect();
    const y = box.top + box.height / 2;
    const send = (type: string, x: number) =>
      list.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, clientX: x, clientY: y }));
    send('pointerdown', box.left + box.width * 0.7);
    send('pointerup', box.left + box.width * 0.7 - 120);
  });
  await expect(stage(page).locator('.cx-stage__pos')).toHaveText('4 / 5');
  await page.waitForTimeout(100);
  await expect(skipButton).toBeFocused();
  // Back to card 3 (a right swipe) for the rest of the walk.
  await stage(page).locator('.cx-cards').evaluate(list => {
    const box = list.getBoundingClientRect();
    const y = box.top + box.height / 2;
    const send = (type: string, x: number) =>
      list.dispatchEvent(new PointerEvent(type, { bubbles: true, isPrimary: true, clientX: x, clientY: y }));
    send('pointerdown', box.left + box.width * 0.3);
    send('pointerup', box.left + box.width * 0.3 + 120);
  });
  await expect(stage(page).locator('.cx-stage__pos')).toHaveText('3 / 5');
  await page.setViewportSize({ width: 1024, height: 768 });
  await expect(stage(page).locator('.cx-cards li:visible')).toHaveCount(5);
  await expect(page.getByText('已翻開 1 / 5')).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(stage(page).locator('.cx-stage__pos')).toHaveText('3 / 5');

  for (const n of [3, 4, 5]) {
    await expect(stage(page).locator('.cx-stage__pos')).toHaveText(`${n} / 5`);
    await solo.click();
    if (n < 5) await solo.click();
  }
  await expect(solo).toHaveText('查看整包');
  // All five need not be up: card 2 was swiped past. The pack is still whole on the results.
  await solo.click();
  await expect(stage(page)).toHaveAttribute('data-phase', 'results', { timeout: 10_000 });
  await expect(stage(page).locator('.cx-slot')).toHaveCount(5);
  expect(await draws(page)).toBe(1);
  expect(await owned(page)).toBe(5);
});

test('phone: a second tap on a first-time card while it turns is ignored; the button still moves on', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/gacha');
  await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
  await openSealed(page);
  await tearButton(page).click();
  await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
  const pos = stage(page).locator('.cx-stage__pos');
  const current = stage(page).locator('.cx-cards li.is-current .cx-slot');
  // A fresh collection: every card is first-time, so its turn holds for the debut (920 ms).
  await expect(current.locator('.card')).toHaveAttribute('data-fx', 'debut');
  await current.click();
  await current.click();
  await expect(pos).toHaveText('1 / 5');
  await expect(current.locator('.card')).toHaveClass(/is-up/);
  // Once it is up, a tap moves on as before.
  await page.waitForTimeout(1000);
  await current.click();
  await expect(pos).toHaveText('2 / 5');
  // The step button is never held back: flip, then straight to the next card.
  const solo = stage(page).locator('.cx-stage__buttons .cx-btn--light');
  await solo.click();
  await solo.click();
  await expect(pos).toHaveText('3 / 5');
});

// IDOL-033: phones get pack A (about 55 % of the height, the open button still on the first screen);
// wide and tall screens get pack B (about 70 %) with the title and buttons beside it.
for (const { width, height, min, max, beside } of [
  { width: 390, height: 844, min: 0.5, max: 0.62, beside: false },
  { width: 1440, height: 900, min: 0.66, max: 0.78, beside: true },
  // IDOL-034: common laptop viewports (browser toolbars take 100–150 px of the screen) are side by side too.
  { width: 1280, height: 720, min: 0.66, max: 0.78, beside: true },
  { width: 1440, height: 780, min: 0.66, max: 0.78, beside: true },
  { width: 1536, height: 730, min: 0.66, max: 0.78, beside: true },
  { width: 1920, height: 950, min: 0.66, max: 0.78, beside: true },
]) {
  test(`hero at ${width}×${height}: the pack is ${min * 100}–${max * 100} % of the height, open button on the first screen (IDOL-033)`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem('cookie_consent', 'accepted'));
    await page.setViewportSize({ width, height });
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    const pack = (await page.locator('.cx-hero__pack').boundingBox())!;
    const open = (await openButton(page).boundingBox())!;
    const title = (await page.locator('.cx-headline').boundingBox())!;
    expect(pack.height / height).toBeGreaterThanOrEqual(min);
    expect(pack.height / height).toBeLessThanOrEqual(max);
    expect(open.y + open.height).toBeLessThanOrEqual(height);
    if (beside) expect(pack.x + pack.width).toBeLessThan(title.x);
    else expect(title.y + title.height).toBeLessThanOrEqual(pack.y + 8);
    // No English slogans on the page.
    await expect(page.locator('.cx')).not.toContainText('EVERY IDOL');
    await expect(page.locator('.cx')).not.toContainText('FREE TO COLLECT');
  });
}

// IDOL-035: opening keeps the pack's size. 375×667 is the other way round: the page pack shrinks for the
// cookie banner, the stage keeps its own larger pack so the tear area does not shrink.
// The 390×844 first visit (cookie banner up) shrinks the page pack via --hero-pw, so the stage must follow it, not grow.
for (const { width, height, min, max = Infinity, banner = false } of [
  { width: 1280, height: 720, min: 0.95 },
  { width: 390, height: 844, min: 0.95 },
  { width: 390, height: 844, min: 0.95, max: 1.05, banner: true },
  { width: 375, height: 667, min: 1 },
]) {
  test(`stage at ${width}×${height}${banner ? ' (cookie banner)' : ''}: the sealed pack is at least ${min * 100} % of the page pack and fits between bar and buttons (IDOL-035)`, async ({ page }) => {
    if (!banner) await page.addInitScript(() => localStorage.setItem('cookie_consent', 'accepted'));
    await page.setViewportSize({ width, height });
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    // Layout size: the page pack is tilted, so its bounding box is wider than the pack.
    const size = (sel: string) => page.locator(sel).evaluate(el => ({ w: (el as HTMLElement).offsetWidth, h: (el as HTMLElement).offsetHeight }));
    const hero = await size('.cx-hero__pack .pack');
    await openSealed(page);
    const onStage = await size('.cx-stage .pack');
    expect(onStage.w / hero.w).toBeGreaterThanOrEqual(min);
    expect(onStage.h / hero.h).toBeGreaterThanOrEqual(min);
    expect(onStage.w / hero.w).toBeLessThanOrEqual(max);
    await expect.poll(() => page.evaluate(() => document.querySelector('.cx-stage__pack')!.getAnimations().length)).toBe(0);
    const pack = (await stage(page).locator('.pack').boundingBox())!;
    const bar = (await stage(page).locator('.cx-stage__bar').boundingBox())!;
    expect(pack.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    expect(pack.y + pack.height).toBeLessThanOrEqual((await tearButton(page).boundingBox())!.y);
  });
}

// From 960 wide and 600 tall it is the side-by-side layout (pack B, IDOL-033/034): both open buttons sit beside the pack.
for (const [width, height] of [[375, 667], [390, 844], [1024, 768], [960, 600], [1023, 650], [1280, 680], [1366, 657], [1280, 720], [1440, 780], [1536, 730], [1440, 900]]) {
  test(`first visit at ${width}×${height}: the cookie banner covers none of the pack controls`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    const banner = page.locator('.cookie-banner');
    await expect(banner).toBeVisible();
    const top = (await banner.boundingBox())!.y;
    const controls = page.locator('.cx-packs .cx-chip, .cx-packs .cx-switch, .cx-cta .cx-btn');
    expect(await controls.count()).toBe(5);
    for (const box of await controls.evaluateAll(els => els.map(e => e.getBoundingClientRect().bottom))) {
      expect(box).toBeLessThanOrEqual(top);
    }
    if (width >= 960 && height >= 600) {
      const pack = (await page.locator('.cx-hero__pack').boundingBox())!;
      for (const btn of await page.locator('.cx-cta .cx-btn').all()) expect((await btn.boundingBox())!.x).toBeGreaterThan(pack.x + pack.width);
    }
  });
}

test.describe('touch', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('a finger tap does not tear; a finger held and pulled sideways does, in small steps', async ({ page }) => {
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await openButton(page).tap();
    await expect(stage(page)).toHaveAttribute('data-phase', 'sealed', { timeout: 10_000 });
    const pack = (await stage(page).locator('.pack').boundingBox())!;
    const x = pack.x + pack.width * 0.25;
    const y = pack.y + pack.width * 0.22;
    await page.touchscreen.tap(x, y);
    await page.waitForTimeout(600);
    await expect(stage(page)).toHaveAttribute('data-phase', 'sealed');
    expect(await ripScale(page)).toBe(0);

    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, px: number) => cdp.send('Input.dispatchTouchEvent', {
      type, touchPoints: type === 'touchEnd' ? [] : [{ x: px, y, id: 1 }],
    });
    // Half way, let go: springs back, still sealed.
    await touch('touchStart', x);
    for (let k = 1; k <= 10; k++) await touch('touchMove', x + pack.width * 0.04 * k);
    expect(await ripScale(page)).toBeGreaterThan(0.3);
    await touch('touchEnd', x);
    await expect.poll(() => ripScale(page)).toBe(0);
    await expect(stage(page)).toHaveAttribute('data-phase', 'sealed');
    // Past 50 %: the pack tears open, written once.
    await touch('touchStart', x);
    for (let k = 1; k <= 12; k++) await touch('touchMove', x + pack.width * 0.06 * k);
    await touch('touchEnd', x);
    await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
    expect(await draws(page)).toBe(1);
  });
});

/** Records every audible <audio> play the page asks for, by file name, before the page's own scripts run. */
const recordPlays = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { plays: string[] };
  w.plays = [];
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) {
    if (!this.muted) w.plays.push(this.src.split('/').pop() ?? ''); // muted: the iOS unlock on a press
    return play.call(this);
  };
});
const plays = (page: Page) => page.evaluate(() => (window as unknown as { plays: string[] }).plays);

for (const [width, height] of [[1440, 900], [390, 844]]) {
  test(`sounds at ${width}: tear, flip, NEW shimmer; files answer 200; the switch silences all (IDOL-032)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error' && !/googlesyndication|doubleclick|adtraffic|googletagmanager|google-analytics|cdn-cgi/.test(m.location().url)) errors.push(`${m.text()} (${m.location().url})`); });
    const audio: { file: string; status: number; type: string }[] = [];
    page.on('response', r => { if (r.url().includes('/collection/sound/')) audio.push({ file: r.url().split('/').pop()!, status: r.status(), type: r.headers()['content-type'] ?? '' }); });
    await recordPlays(page);
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await expect(page.getByLabel('音效')).toBeChecked();
    await page.screenshot({ path: `test-results/idol-032-gacha-switch-${width}.png` });
    await openSealed(page);
    await tearButton(page).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
    // First pack ever: every card is NEW. A tap while the cards are still being dealt is ignored.
    await expect(width < 600 ? stage(page).locator('.cx-stage__buttons .cx-btn--light') : stage(page).locator('.cx-slot').first()).toBeFocused({ timeout: 5_000 });
    const flipOne = width < 600 ? stage(page).locator('.cx-stage__buttons .cx-btn--light') : stage(page).locator('.cx-slot').first();
    await flipOne.click();
    await expect.poll(() => plays(page)).toEqual(['tear.m4a', 'flip.m4a', 'new-card.m4a']);
    for (const file of ['tear.m4a', 'flip.m4a', 'reveal-all.m4a', 'new-card.m4a']) {
      // page.request skips context.route: ask the local server directly, never idolmaps.com.
      const res = hostMap
        ? await page.request.get(`http://${hostMap}/collection/sound/${file}`, { headers: { host: 'idolmaps.com' } })
        : await page.request.get(`/collection/sound/${file}`);
      expect(res.status(), file).toBe(200);
      expect(res.headers()['content-type'], file).toMatch(/audio\/(mp4|x-m4a|aac)/);
    }
    expect(audio.every(a => a.status === 200 || a.status === 206), JSON.stringify(audio)).toBeTruthy();
    // The catalog came through the Supabase guard (so the guard is live), and nothing was written.
    expect(supabase.allowed.some(r => r.includes('/rpc/get_collection_cards') || r.startsWith('GET ')), JSON.stringify(supabase)).toBeTruthy();
    expect(supabase.blocked, 'blocked Supabase requests').toEqual([]);

    await page.getByRole('button', { name: '跳過', exact: true }).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'results');
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await page.getByLabel('音效').uncheck();
    expect(await page.evaluate(() => localStorage.getItem('idolmaps.collection.sound'))).toBe('off');
    await page.reload();
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await expect(page.getByLabel('音效')).not.toBeChecked();
    await openSealed(page);
    await tearButton(page).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
    await flipOne.click();
    await page.waitForTimeout(500);
    expect(await plays(page)).toEqual([]);
    expect(errors).toEqual([]);
  });
}

for (const [width, height] of [[1440, 900], [390, 844]]) {
  test(`terms credit the CC BY shimmer at ${width} (IDOL-032)`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto('/terms');
    const credit = page.locator('li', { hasText: 'shimmer_1' });
    await expect(credit).toBeVisible({ timeout: 30_000 });
    await expect(credit.getByRole('link', { name: 'shimmer_1' })).toHaveAttribute('href', 'https://opengameart.org/content/shimmer-glitter-magic');
    await expect(credit).toContainText('The Berklee College of Music');
    await expect(credit).toContainText('CC BY 3.0');
    await credit.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `test-results/idol-032-terms-credit-${width}.png` });
  });
}

/** A guest collection of `n` cards (made-up ids: only the header count reads them). */
const seedCollection = (page: Page, n: number) => page.addInitScript(count => {
  const t = '2026-12-01T00:00:00.000Z';
  const entries: Record<string, unknown> = {};
  for (let i = 0; i < count; i++) {
    entries[`00000000-0000-4000-8000-${String(i).padStart(12, '0')}`] = { quantity: 1, firstCollectedAt: t, lastCollectedAt: t };
  }
  if (!localStorage.getItem('idolmaps.collection')) {
    localStorage.setItem('idolmaps.collection', JSON.stringify({ version: 1, entries, draws: [], settings: { fast: false } }));
  }
}, n);

// IDOL-044: the brand folds to IDOLMAPS once 收藏冊's digits no longer fit beside it (gacha.component.css).
const brandFolds = (width: number, count: number) => String(count).length >= (width < 370 ? 2 : width < 380 ? 3 : width < 400 ? 4 : 5);

for (const width of [360, 375, 390]) {
  for (const count of [0, 9, 10, 128, 1000]) {
    test(`header fits at ${width} with 收藏冊・${count}: nothing past the right edge (IDOL-032, IDOL-044)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await seedCollection(page, count);
      await page.goto('/gacha');
      const book = page.locator('.cx-head .cx-book');
      await expect(book).toHaveText(`收藏冊・${count}`, { timeout: 30_000 });
      const right = (await book.boundingBox())!;
      const sound = (await page.locator('.cx-head__sound').boundingBox())!;
      const doc = await page.evaluate(() => document.documentElement.scrollWidth);
      // The button's right border stays on screen with room to spare, and nothing scrolls sideways.
      expect(right.x + right.width, 'collection button right edge').toBeLessThanOrEqual(width - 8);
      expect(sound.x + sound.width).toBeLessThanOrEqual(right.x);
      expect(sound.width).toBeGreaterThanOrEqual(44);
      expect(doc).toBeLessThanOrEqual(width);
      // IDOL-044 A: ← 回首頁, 64×44 at x = 12, 8 px before the brand; the brand never runs into the sound switch.
      const home = (await page.locator('.cx-head .cx-home').boundingBox())!;
      const brand = (await page.locator('.cx-head .cx-brand').boundingBox())!;
      expect([home.x, home.width, home.height]).toEqual([12, 64, 44]);
      expect(brand.x - (home.x + home.width)).toBeCloseTo(8, 0);
      expect(brand.x + brand.width).toBeLessThanOrEqual(sound.x);
      await expect(page.locator('.cx-head .cx-home')).toHaveText('回首頁');
      await expect(page.locator('.cx-head .cx-brand span')).toBeVisible();
      const collectionSize = await page.locator('.cx-head .cx-brand strong').evaluate(e => getComputedStyle(e).fontSize);
      expect(collectionSize, 'COLLECTION folded').toBe(brandFolds(width, count) ? '0px' : '18px');
      await expect(page.locator('.cx-head .cx-brand')).toHaveAccessibleName(/COLLECTION/);
      await expect(page.getByLabel('音效')).toBeChecked();
      await page.locator('.cx-head').screenshot({ path: `test-results/idol-044-header-${width}-${count}.png` });
      console.log(`header ${width} 收藏冊・${count}: book right ${(right.x + right.width).toFixed(1)} / ${width}`);
    });
  }
}

test('at 1440 the way home is ← 回首頁, 88×44 at the header edge, 16 px before the brand, focus ring 2 px ink (IDOL-044)', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/gacha');
  await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
  const link = page.locator('.cx-head .cx-home');
  const home = (await link.boundingBox())!;
  const brand = (await page.locator('.cx-head .cx-brand').boundingBox())!;
  expect([home.x, home.width, home.height]).toEqual([176, 88, 44]);
  expect(brand.x - (home.x + home.width)).toBeCloseTo(16, 0);
  const style = await link.evaluate(e => {
    const s = getComputedStyle(e);
    return { color: s.color, bg: s.backgroundColor, border: s.borderTopWidth, size: getComputedStyle(e.querySelector('span')!).fontSize };
  });
  expect(style).toEqual({ color: 'rgb(33, 27, 56)', bg: 'rgba(0, 0, 0, 0)', border: '0px', size: '14px' });
  // Hover: the words underline, still no fill or border (收藏冊 stays the only outlined button).
  await link.hover();
  expect(await link.evaluate(e => [getComputedStyle(e.querySelector('span')!).textDecorationLine, getComputedStyle(e).backgroundColor, getComputedStyle(e).borderTopWidth]))
    .toEqual(['underline', 'rgba(0, 0, 0, 0)', '0px']);
  await page.mouse.move(0, 400);
  // Tab from the skip link (if any) until the way home has focus.
  for (let i = 0; i < 5 && !(await link.evaluate(e => e === document.activeElement)); i++) await page.keyboard.press('Tab');
  const ring = await link.evaluate(e => { const s = getComputedStyle(e); return [s.outlineStyle, s.outlineWidth, s.outlineColor, s.outlineOffset]; });
  expect(ring).toEqual(['solid', '2px', 'rgb(33, 27, 56)', '2px']);
});

for (const width of [1440, 390]) {
  test(`← 回首頁 in the /gacha header goes back to the Idol Maps home page at ${width}, no GA event (IDOL-041, IDOL-044)`, async ({ page }) => {
    await page.setViewportSize({ width, height: width > 500 ? 900 : 844 });
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    const events = () => page.evaluate(() => ((window as unknown as { dataLayer?: IArguments[] }).dataLayer ?? [])
      .map(args => Array.from(args)).filter(a => a[0] === 'event' && a[1] !== 'page_view').map(a => a[1]));
    const before = await events();
    const link = page.getByRole('link', { name: '回首頁（Idol Maps）', exact: true });
    await expect(link).toHaveAccessibleName(/^回首頁/);
    await link.click();
    await expect(page).toHaveURL(/\/$/);
    await page.locator('app-home').waitFor();
    expect(await events()).toEqual(before);
  });
}

test('the sound credit link on /gacha lands on the copyright section of /terms (IDOL-032)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/gacha');
  await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
  await page.getByRole('link', { name: '音效來源' }).click();
  await expect(page).toHaveURL(/\/terms#copyright$/);
  await expect(page.locator('#copyright')).toBeInViewport({ timeout: 10_000 });
  await expect(page.locator('li', { hasText: 'shimmer_1' })).toBeVisible();
});

// IDOL-033 (owner 12-08): the pink/purple ambient gradient stays everywhere except the home page and /gacha.
const ambient = (page: Page) => page.evaluate(() => {
  const body = getComputedStyle(document.body).backgroundImage;
  const overlay = document.querySelector('.global-ambient-bg');
  const layer = overlay && getComputedStyle(overlay).display !== 'none' ? getComputedStyle(overlay).backgroundImage : 'none';
  return { body: body.includes('radial-gradient'), overlay: layer.includes('radial-gradient') };
});

for (const theme of ['light', 'dark']) {
  test(`ambient gradient (${theme}): none on / and /gacha, kept on /events and /about, also after in-app navigation (IDOL-033)`, async ({ page }) => {
    await page.addInitScript(t => { localStorage.setItem('theme', t); localStorage.setItem('cookie_consent', 'accepted'); }, theme);
    await page.setViewportSize({ width: 1440, height: 900 });
    for (const [path, ready, shown] of [
      ['/', 'app-home', false], ['/gacha', 'app-gacha', false], ['/events', 'app-root', true], ['/about', 'app-root', true],
    ] as const) {
      await page.goto(path);
      await page.locator(ready).first().waitFor();
      await expect(page.locator('html')).toHaveAttribute('data-theme', theme);
      expect(await ambient(page), path).toEqual({ body: shown, overlay: shown });
    }
    // /about → home through the router: the gradient goes with the page, not on a reload.
    await page.locator('a[href="/"]').first().click();
    await page.locator('app-home').waitFor();
    expect(await ambient(page), 'about → home').toEqual({ body: false, overlay: false });
  });
}

/**
 * IDOL-040: `n` real pool cards (current, with a photo), the smallest group's members first, so the
 * seeded collection already holds one finished group. Read through the page so the host map applies.
 */
async function seedPoolCards(page: Page, n: number) {
  await page.goto('/gacha');
  await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
  const ids = await page.evaluate(async count => {
    type Row = { id: string; photo_url: string | null; is_current?: boolean | null; group_names: string[] | null };
    const rows = (await (await fetch('/api/sukigao-candidates')).json()) as Row[];
    const pool = rows.filter(r => r.is_current !== false && r.photo_url?.trim());
    const byGroup = new Map<string, string[]>();
    for (const r of pool) for (const g of r.group_names ?? []) byGroup.set(g, [...(byGroup.get(g) ?? []), r.id]);
    const smallest = [...byGroup.values()].filter(m => m.length >= 2).sort((a, b) => a.length - b.length)[0] ?? [];
    return [...new Set([...smallest, ...pool.map(r => r.id)])].slice(0, count);
  }, n);
  await page.evaluate(list => {
    const t = '2026-12-01T00:00:00.000Z';
    const entries = Object.fromEntries(list.map(id => [id, { quantity: 1, firstCollectedAt: t, lastCollectedAt: t }]));
    localStorage.setItem('idolmaps.collection', JSON.stringify({ version: 1, entries, draws: [], settings: { fast: false } }));
  }, ids);
  return ids;
}

const shots = process.env['COLLECTION_SHOTS'] ?? 'test-results';

/** Every gtag('event', …) call. GA's script is blocked above; the page's own gtag still fills dataLayer. */
const gaEvents = (page: Page, name: string) => page.evaluate(n => ((window as unknown as { dataLayer?: IArguments[] }).dataLayer ?? [])
  .map(args => Array.from(args)).filter(a => a[0] === 'event' && a[1] === n).map(a => a[2]), name);
const settled = (page: Page) => page.waitForFunction(() =>
  document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getComputedTiming().iterations === Infinity));

for (const [label, viewport] of [['1440', DESKTOP], ['390', { width: 390, height: 844 }]] as const) {
  test(`badges at ${label}: a pack that reaches 25 members unlocks a badge in a dialog; the book shows the badge wall (IDOL-043)`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.addInitScript(() => localStorage.setItem('cookie_consent', 'accepted'));
    expect(await seedPoolCards(page, 24)).toHaveLength(24);
    await page.reload();
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await openButton(page).click();
    await skipPackButton(page).click();
    await page.getByRole('button', { name: '跳過', exact: true }).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'results');

    const dialog = page.getByRole('dialog', { name: '初次相遇' });
    await expect(dialog).toBeVisible({ timeout: 5_000 });
    await expect(dialog).toContainText('解鎖新徽章');
    await expect(dialog).toContainText('收集 25 位成員');
    await expect(dialog.locator('img')).toHaveJSProperty('complete', true);
    expect(await dialog.locator('img').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    // Read out with the results, through the stage's one live region.
    await expect(stage(page).locator('.cx-sr')).toContainText('解鎖徽章：初次相遇');
    expect(await gaEvents(page, 'collection_goal_reached')).toEqual([{ goal: 'members', threshold: '25' }]);
    await expect(dialog.getByRole('button', { name: '收下' })).toBeFocused();
    await settled(page);
    await page.screenshot({ path: `${shots}/idol-043-pack-badge-${label}.png` });

    await dialog.getByRole('button', { name: '收下' }).click();
    await expect(dialog).toBeHidden();
    await expect(stage(page)).toHaveAttribute('data-phase', 'results');
    await expect(stage(page).locator('.cx-stage__summary')).toBeFocused();

    await page.goto('/collection');
    const goals = page.locator('section[aria-labelledby="bk-goals"]');
    await expect(goals.getByRole('heading', { name: '收集目標' })).toBeVisible({ timeout: 30_000 });
    const memberGoal = goals.locator('.bk__goal').first();
    await expect(memberGoal.locator('.bk__gnum')).toHaveText(/^(2[5-9]) \/ 50$/);
    await expect(memberGoal.locator('.bk__badge')).toHaveCount(5);
    await expect(memberGoal.locator('.bk__badge:not(.is-locked) .bk__badgename')).toHaveText(['初次相遇']);
    await expect(memberGoal.locator('.bk__badge.is-current .bk__badgename')).toHaveText('初次相遇');
    expect(await memberGoal.locator('.bk__badge.is-locked').first().evaluate(el => getComputedStyle(el).filter)).toBe('grayscale(1)');
    await expect(memberGoal.locator('.bk__goalnext')).toHaveText(/^目前 2[5-9] 位，距「漸入佳境」還差 2[1-5] 位$/);
    const groupGoal = goals.locator('.bk__goal').nth(1);
    await expect(groupGoal.locator('.bk__badge').first()).not.toHaveClass(/is-locked/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    for (const img of await goals.locator('img').all()) await img.scrollIntoViewIfNeeded();
    await goals.evaluate(el => el.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: `${shots}/idol-043-book-badges-${label}.png` });
  });
}

// IDOL-041: the ways into COLLECTION from the rest of the site, each counted in GA by kind of entry only.
const gachaEntryEvents = (page: Page) => page.evaluate(() =>
  ((window as unknown as { dataLayer?: unknown[][] }).dataLayer ?? [])
    .filter(a => a[0] === 'event' && a[1] === 'gacha_entry_click')
    .map(a => a[2]));

/** A group whose pack has members to draw: the first one in the /gacha group picker. */
async function drawableGroupId(page: Page): Promise<string> {
  await page.goto('/gacha');
  await page.getByRole('button', { name: /團體卡包/ }).click();
  await page.locator('.cx-picker__list button').first().click();
  await expect(page).toHaveURL(/[?&]group=[0-9a-f-]{36}/);
  return new URL(page.url()).searchParams.get('group')!;
}

for (const width of [1440, 390]) {
  test.describe(`entries into COLLECTION at ${width} (IDOL-041)`, () => {
    test.use({ viewport: { width, height: width > 500 ? 900 : 844 } });
    test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => localStorage.setItem('cookie_consent', 'accepted'));
    });

    test('group page: the entry opens that group\'s pack and sends source=group', async ({ page }) => {
      const id = await drawableGroupId(page);
      const catalogReads: string[] = [];
      page.on('request', r => { if (/collection-cards|sukigao-candidates|get_collection_cards|get_sukigao_candidates/.test(r.url())) catalogReads.push(r.url()); });
      await page.goto(`/group/${id}`);
      await page.locator('h1').first().waitFor();
      await page.waitForTimeout(2_000);
      // @defer (on viewport): nothing reads the catalogue until the reader nears the bottom.
      expect(catalogReads, 'catalogue read before scrolling').toEqual([]);
      const entry = page.locator('app-collection-entry a');
      await expect(async () => {
        await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
        await expect(entry).toHaveAttribute('href', `/gacha?group=${id}`, { timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      expect(catalogReads.length).toBeGreaterThan(0);
      await entry.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `test-results/idol-041-group-${width}.png` });
      await entry.click();
      await expect(page).toHaveURL(new RegExp(`/gacha\\?group=${id}$`));
      await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
      expect(await gachaEntryEvents(page)).toEqual([{ source: 'group' }]);
    });

    test('member page: the entry opens their current group\'s pack and sends source=member', async ({ page }) => {
      const id = await drawableGroupId(page);
      await page.goto(`/group/${id}`);
      const memberHref = await page.locator('a[href^="/member/"]').first().getAttribute('href', { timeout: 30_000 });
      await page.goto(memberHref!);
      const entry = page.locator('app-collection-entry a');
      await expect(entry).toHaveAttribute('href', /^\/gacha(\?group=[0-9a-f-]{36})?$/, { timeout: 30_000 });
      const href = (await entry.getAttribute('href'))!;
      // No group name in the title: the member page does not check that the group's pack has anyone in it.
      await expect(entry).toContainText(href === '/gacha' ? '開全偶像卡包' : '開偶像卡包');
      // The link is in the server-rendered page; a tap before hydration is a plain page load with no event.
      await page.waitForFunction(() => ((window as unknown as { dataLayer?: unknown[][] }).dataLayer ?? [])
        .some(a => a[0] === 'event' && a[1] === 'view_member'), null, { timeout: 30_000 });
      await entry.click();
      await expect(page).toHaveURL(new RegExp(`${href.replace('?', '\\?')}$`));
      await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
      expect(await gachaEntryEvents(page)).toEqual([{ source: 'member' }]);
    });

    test('home carousel: the COLLECTION card opens the ALL IDOLS pack and sends source=home_banner', async ({ page }) => {
      const served = await (await page.goto('/'))!.text();
      // The server-rendered (prerendered) page already lists the COLLECTION card first.
      const promos = served.slice(served.indexOf('<app-swipe-carousel'));
      expect(served).toContain('<app-swipe-carousel');
      expect(promos.indexOf('href="/gacha"')).toBeGreaterThan(-1);
      expect(promos.indexOf('href="/gacha"')).toBeLessThan(promos.indexOf('href="/view"'));
      const carousel = page.locator('app-swipe-carousel.home-promos');
      await expect(carousel.locator('.sc-dot')).toHaveCount(3, { timeout: 30_000 });
      // IDOL-041 R1: the first card, already showing; the prerendered page has it first too.
      await expect(carousel.locator('.sc-track > a').first()).toHaveAttribute('href', '/gacha');
      await expect(carousel.locator('.sc-dot').first()).toHaveAttribute('aria-current', 'true');
      const card = carousel.locator('a[href="/gacha"]');
      await expect(card).toBeInViewport();
      await expect(card).toContainText('偶像卡包');
      await card.click();
      await expect(page).toHaveURL(/\/gacha$/);
      await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
      expect(await gachaEntryEvents(page)).toEqual([{ source: 'home_banner' }]);
    });
  });
}

test('a badge never opens over the zoomed card: it waits until the zoom closes (IDOL-043)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cookie_consent', 'accepted'));
  await seedPoolCards(page, 24);
  await page.reload();
  await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
  await openButton(page).click();
  await skipPackButton(page).click();
  // Zoom the first card the moment the results are up, well inside the badge's 600 ms wait.
  await page.evaluate(() => {
    const stageEl = document.querySelector('.cx-stage')!;
    new MutationObserver((_, observer) => {
      if (stageEl.getAttribute('data-phase') !== 'results') return;
      observer.disconnect();
      document.querySelector<HTMLElement>('.cx-stage .cx-slot')?.click();
    }).observe(stageEl, { attributes: true, attributeFilter: ['data-phase'] });
  });
  await page.getByRole('button', { name: '跳過', exact: true }).click();
  const zoom = page.locator('dialog.zm');
  const badge = page.locator('dialog.cx-badge');
  await expect(zoom).toHaveJSProperty('open', true);
  await page.waitForTimeout(1_500); // past the badge's wait, with the zoom still open
  await expect(badge).toHaveJSProperty('open', false);
  expect(await page.evaluate(() => [...document.querySelectorAll('dialog[open]')].map(d => d.className.split(' ')[0]))).toEqual(['zm']);

  await page.keyboard.press('Escape');
  await expect(zoom).toHaveJSProperty('open', false);
  await expect(page.getByRole('dialog', { name: '初次相遇' })).toBeVisible({ timeout: 5_000 });
  expect(await page.evaluate(() => [...document.querySelectorAll('dialog[open]')].map(d => d.className.split(' ')[0]))).toEqual(['cx-badge']);
});

test('a click on the badge card\'s inset does not close it; one on the backdrop does (IDOL-043)', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('cookie_consent', 'accepted'));
  await seedPoolCards(page, 24);
  await page.reload();
  await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
  await openButton(page).click();
  await skipPackButton(page).click();
  await page.getByRole('button', { name: '跳過', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '初次相遇' });
  await expect(dialog).toBeVisible({ timeout: 5_000 });
  await settled(page);
  const box = (await dialog.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 8); // inside the card, in its top padding
  await expect(dialog).toBeVisible();
  await page.mouse.click(box.x + box.width / 2, Math.max(4, box.y - 20)); // the backdrop above it
  await expect(dialog).toBeHidden();
});

test('reduced motion: the badge dialog comes up still, at once (IDOL-043)', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(() => localStorage.setItem('cookie_consent', 'accepted'));
  await seedPoolCards(page, 24);
  await page.reload();
  await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
  await openButton(page).click();
  await tearButton(page).click();
  await page.getByRole('button', { name: '全部翻開' }).click();
  const dialog = page.getByRole('dialog', { name: '初次相遇' });
  await expect(dialog).toBeVisible({ timeout: 10_000 });
  expect(await dialog.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(stage(page)).toHaveAttribute('data-phase', 'results');
});

/** Where the IDOL-042 screenshots go (set by the person running it); none when unset. */
const shotDir = process.env['E2E_SHOT_DIR'];
const PHONE = { width: 390, height: 844 };

for (const [device, viewport] of [['desktop', DESKTOP], ['phone', PHONE]] as const) {
  test(`${device}: "share this card" shares the image alone, downloads it, copies a link that opens the card (IDOL-042)`, async ({ page, context }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.setViewportSize(viewport);
    // The phone has a share sheet that takes files; the desktop path is the one without (the fallback).
    await page.addInitScript(phone => {
      localStorage.setItem('cookie_consent', 'accepted');
      const calls: unknown[] = [];
      Object.assign(window, { __shares: calls });
      Object.defineProperty(navigator, 'share', {
        configurable: true,
        value: phone ? (data: ShareData) => { calls.push({ keys: Object.keys(data), files: data.files?.map(f => [f.name, f.type]) }); return Promise.resolve(); } : undefined,
      });
      Object.defineProperty(navigator, 'canShare', { configurable: true, value: phone ? () => true : undefined });
    }, device === 'phone');
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await page.getByLabel('快速開包').check();
    await openButton(page).click();
    await page.getByRole('button', { name: '跳過', exact: true }).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'results', { timeout: 10_000 });
    const slot = stage(page).locator('.cx-slot:visible').first();
    const cardId = await slot.getAttribute('data-card-id');
    await slot.click();
    const zoom = page.locator('dialog.zm');
    await expect(zoom).toBeVisible();
    const name = (await zoom.locator('.zm__name').textContent())!.trim();
    await zoom.getByRole('button', { name: '分享這張卡' }).click();
    const sheet = page.locator('dialog.sh');
    await expect(sheet.locator('.sh__preview img')).toBeVisible({ timeout: 15_000 });
    if (shotDir) await page.screenshot({ path: `${shotDir}/${device}-${viewport.width}-share-sheet.png` });

    if (device === 'phone') {
      await sheet.getByRole('button', { name: '分享圖片' }).click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { __shares: unknown[] }).__shares.length)).toBe(1);
      const [call] = await page.evaluate(() => (window as unknown as { __shares: unknown[] }).__shares);
      expect(call).toEqual({ keys: ['files'], files: [[`idolmaps-card-${cardId}-x.png`, 'image/png']] });
    } else {
      await expect(sheet.getByRole('button', { name: '分享圖片' })).toHaveCount(0);
    }

    const download = page.waitForEvent('download');
    await sheet.getByRole('button', { name: '下載圖片' }).click();
    expect((await download).suggestedFilename()).toBe(`idolmaps-card-${cardId}-x.png`);
    if (shotDir) {
      // The images themselves, both formats (IDOL-042 R2: no rarity line on them).
      await (await download).saveAs(`${shotDir}/${device}-share-image-x.png`);
      await sheet.getByRole('button', { name: '直式（限動）' }).click();
      await expect(sheet.locator('.sh__preview img')).toBeVisible({ timeout: 15_000 });
      const story = page.waitForEvent('download');
      await sheet.getByRole('button', { name: '下載圖片' }).click();
      await (await story).saveAs(`${shotDir}/${device}-share-image-story.png`);
      await sheet.getByRole('button', { name: '橫式（X）' }).click();
      await expect(sheet.locator('.sh__preview img')).toBeVisible({ timeout: 15_000 });
    }

    await sheet.getByRole('button', { name: '複製連結' }).click();
    await expect(sheet.locator('.sh__status')).toHaveText('已複製連結');
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toBe(`https://idolmaps.com/collection?card=${cardId}`);

    // The copied link, opened as is (through the local server when E2E_HOST_MAP is set), shows that card.
    const url = new URL(link);
    await page.goto(hostMap ? `http://idolmaps.com${url.pathname}${url.search}` : `${url.pathname}${url.search}`);
    const detail = page.locator('dialog.dt');
    await expect(detail).toBeVisible({ timeout: 30_000 });
    await expect(detail.locator('.dt__name')).toHaveText(name);
    await expect(detail.locator('.dt__card img')).toBeVisible({ timeout: 15_000 });
    if (shotDir) await page.screenshot({ path: `${shotDir}/${device}-${viewport.width}-card-link.png` });
    // Closing the card drops ?card= in place: a reload shows the book, not the card again.
    await detail.getByRole('button', { name: '關閉' }).click();
    await expect(page).toHaveURL(/\/collection$/);
    await page.reload();
    await expect(page.locator('.bk__stats strong').first()).toBeVisible({ timeout: 30_000 });
    await expect(detail).toBeHidden();
    expect(supabase.blocked).toEqual([]);
    expect(errors).toEqual([]);
  });
}

for (const [label, viewport] of [['1440', DESKTOP], ['390', { width: 390, height: 844 }], ['360', { width: 360, height: 740 }]] as const) {
  test(`scope at ${label}: 現役 by default, 包含畢業 draws graduated members, goals stay current, a new visit is 現役 again (IDOL-046)`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize(viewport);
    await seedRandom(page, 46);
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    const rows = await page.evaluate(async () =>
      (await (await fetch('/api/sukigao-candidates')).json()) as { id: string; photo_url: string | null; is_current?: boolean | null }[]);
    const withPhoto = rows.filter(r => r.photo_url?.trim());
    const current = new Set(withPhoto.filter(r => r.is_current !== false).map(r => r.id));
    const former = new Set(withPhoto.filter(r => r.is_current === false).map(r => r.id));
    expect(former.size).toBeGreaterThan(0);

    const scope = page.getByRole('radiogroup', { name: '範圍' });
    const now = scope.getByRole('radio', { name: /現役成員/ });
    const all = scope.getByRole('radio', { name: /包含畢業/ });
    await expect(now).toHaveAttribute('aria-checked', 'true');
    // The page's counts can differ from the raw rows by test records only (isPublicMemberRecord).
    const count = async (radio: typeof now) => Number((await radio.textContent())!.match(/(\d+)\s*位/)![1]);
    expect(await count(now)).toBeLessThanOrEqual(current.size);
    expect(await count(all)).toBeGreaterThan(await count(now));
    expect(await count(all) - await count(now)).toBeLessThanOrEqual(former.size);
    await expect(page.locator('.cx-pool')).toContainText(`${await count(now)} 位成員`);
    await expect(page.locator('.cx-pool')).toContainText(`已收藏 0 / ${await count(now)}`);
    // The shots show the switch and the progress line, so the first-visit cookie banner goes first.
    await page.getByRole('button', { name: '我了解，繼續瀏覽' }).click();
    // Centred, so the progress line clears the corner buttons on a phone.
    await page.locator('.cx-pool').evaluate(el => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: `${shots}/idol-046-gacha-current-${label}.png` });

    await all.click();
    await expect(all).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.cx-pool')).toContainText(`${await count(all)} 位成員`);
    // Progress stays on current members, as the book and the badges count them.
    await expect(page.locator('.cx-pool')).toContainText(`已收藏 0 / ${await count(now)}`);
    // IDOL-048: a one-line hint that graduated members don't move the badges, gone again on 現役.
    const hint = page.locator('.cx-scope__note');
    await expect(hint).toHaveText('畢業、海外活動中成員不算徽章進度，徽章會集得較慢。');
    const lines = await hint.evaluate(el => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return new Set([...range.getClientRects()].map(r => Math.round(r.top))).size;
    });
    expect(lines).toBe(1);
    await now.click();
    await expect(hint).toHaveCount(0);
    await all.click();
    await expect(hint).toBeVisible();
    // Nothing on the switch row runs off a phone screen.
    for (const box of await page.locator('.cx-scope').evaluateAll(els => els.map(e => e.getBoundingClientRect())))
      expect(box.right).toBeLessThanOrEqual(viewport.width);
    await page.locator('.cx-pool').evaluate(el => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: `${shots}/idol-046-gacha-all-${label}.png` });

    // About 38 % of the 包含畢業 pool is graduated: a few packs of 5 find one (0.62^25 < 1e-5 to miss).
    let drawn: string[] = [];
    for (let i = 0; i < 5 && !drawn.some(id => former.has(id)); i++) {
      await (i === 0 ? openButton(page) : page.getByRole('button', { name: '再開一包' })).click();
      await expect(stage(page)).toHaveAttribute('data-phase', 'sealed', { timeout: 10_000 });
      await skipPackButton(page).click();
      await page.getByRole('button', { name: '跳過', exact: true }).click();
      await expect(stage(page)).toHaveAttribute('data-phase', 'results');
      drawn = Object.keys((await stored(page)).entries);
    }
    const graduated = drawn.filter(id => former.has(id));
    expect(graduated.length).toBeGreaterThan(0);
    // A graduated card is labelled as one, never SOLO.
    const labels = await stage(page).locator('.cx-slot').evaluateAll(els => els.map(e => e.getAttribute('aria-label') ?? ''));
    expect(labels.join()).not.toContain('SOLO）');
    const opens = await gaEvents(page, 'pack_open') as { scope?: string; pack_type?: string }[];
    expect(opens.length).toBeGreaterThan(0);
    expect(opens.every(e => e.scope === 'all' && e.pack_type === 'all')).toBe(true);
    expect((await gaEvents(page, 'pack_open_success') as { scope?: string }[]).every(e => e.scope === 'all')).toBe(true);
    await page.screenshot({ path: `${shots}/idol-046-results-all-${label}.png` });

    // The book: the members goal and the header still count current cards only.
    const ownedCurrent = drawn.filter(id => current.has(id)).length;
    await page.goto('/collection');
    await expect(page.locator('.bk__stats strong').first()).toHaveText(String(ownedCurrent), { timeout: 30_000 });
    await expect(page.locator('.bk__gnum').first()).toContainText(`${ownedCurrent}`);
    await page.screenshot({ path: `${shots}/idol-046-book-${label}.png` });

    // A new visit starts at 現役 again.
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await expect(page.getByRole('radiogroup', { name: '範圍' }).getByRole('radio', { name: /現役成員/ })).toHaveAttribute('aria-checked', 'true');
    expect(supabase.blocked).toEqual([]);
    expect(errors).toEqual([]);
  });
}

for (const [label, viewport] of [['1440', DESKTOP], ['390', { width: 390, height: 844 }]] as const) {
  test(`disbanded groups at ${label}: their own picker section, a pack of everyone who was in the group, badge note (IDOL-050)`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.setViewportSize(viewport);
    await page.goto('/gacha');
    await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
    await page.getByRole('button', { name: '我了解，繼續瀏覽' }).click();

    await page.locator('.cx-packs .cx-chip').nth(1).click();
    const section = page.locator('.cx-picker__section');
    await expect(section.locator('h3')).toHaveText('已解散');
    // Under every current group, and each disbanded group fills a pack (MIN_DISBANDED_PACK).
    const items = page.locator('.cx-picker__list > li');
    const at = await section.evaluate(el => [...el.parentElement!.children].indexOf(el));
    expect(at).toBeGreaterThan(0);
    const after = page.locator('.cx-picker__section ~ li button');
    const names = await after.locator('span').allTextContents();
    expect(names.length).toBeGreaterThan(0);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'ja')));
    for (const n of await after.locator('small').allTextContents()) expect(Number(n.match(/\d+/)![0])).toBeGreaterThanOrEqual(5);
    expect(await items.count()).toBe(at + 1 + names.length);
    await section.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/idol-050-picker-${label}.png` });

    const pick = after.first();
    const name = (await pick.locator('span').textContent())!;
    await pick.click();
    await expect(page).toHaveURL(/[?&]group=[0-9a-f-]{36}/);
    const groupId = new URL(page.url()).searchParams.get('group')!;
    await expect(page.locator('.cx-packs .cx-chip').nth(1)).toContainText(name);
    await expect(page.locator('.cx-disbanded__note')).toContainText('徽章只算現役成員');
    await expect(page.locator('.cx-hero__pack .pack-count')).toHaveText('5 CARDS');
    await expect(page.getByRole('radiogroup', { name: '範圍' })).toHaveCount(0);
    await page.locator('.cx-pool').evaluate(el => el.scrollIntoView({ block: 'center' }));
    await page.screenshot({ path: `${shots}/idol-050-pack-${label}.png` });

    // Everyone drawn was in the group (an approved history row), read straight from the public table.
    const members = new Set(await page.evaluate(async ({ url, key, id }) => {
      const res = await fetch(`${url}/rest/v1/history?select=member_id,is_approved&group_id=eq.${id}`, { headers: { apikey: key } });
      return ((await res.json()) as { member_id: string; is_approved: boolean | null }[]).filter(r => r.is_approved !== false).map(r => r.member_id);
    }, { url: environment.supabaseUrl, key: environment.supabaseAnonKey, id: groupId }));
    await openButton(page).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'sealed', { timeout: 10_000 });
    await skipPackButton(page).click();
    await page.getByRole('button', { name: '跳過', exact: true }).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'results');
    // A fresh book: everything in it came from this pack.
    const drawn = Object.keys((await stored(page)).entries);
    expect(drawn.length).toBe(5);
    for (const id of drawn) expect(members.has(id)).toBe(true);
    const opens = await gaEvents(page, 'pack_open') as { scope?: string; pack_type?: string }[];
    expect(opens.at(-1)).toEqual(expect.objectContaining({ pack_type: 'group', scope: 'all' }));
    // The results FLIP and the card turns settle before the shot.
    await stage(page).locator('.cx-slot').first().evaluate(el => Promise.all(el.getAnimations({ subtree: true })
      .filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished)));
    await page.waitForTimeout(800);
    // A card of someone now current elsewhere can still finish a current group (badges as before). Once the
    // badge delay is over, the assertion lets the locator handler put that dialog away.
    await page.waitForTimeout(600);
    await expect(page.locator('dialog.cx-badge[open]')).toHaveCount(0);
    await page.screenshot({ path: `${shots}/idol-050-results-${label}.png` });
    expect(supabase.blocked).toEqual([]);
    expect(errors).toEqual([]);
  });
}
