import { expect, Page, test } from '@playwright/test';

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
if (hostMap) {
  test.beforeEach(async ({ context }) => {
    // A production build loads AdSense, whose auto ads can open a full-page vignette on a link tap
    // (#google_vignette) and hold the navigation. The flow under test is ours, so ads stay out.
    await context.route(/googlesyndication\.com|doubleclick\.net|adtrafficquality\.google/, route => route.abort());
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
const resultNames = async (page: Page) =>
  (await stage(page).locator('.cx-slot').evaluateAll(els => els.map(e => e.getAttribute('aria-label') ?? '')))
    .map(label => label.replace(/^第 \d 張：/, '').replace(/，NEW$/, ''));
const stored = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('idolmaps.collection') ?? 'null'));

test('guest opens a pack, reveals, opens another, and the collection survives a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(e.message));
  await seedRandom(page, 11);
  await page.goto('/gacha');
  await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });

  await openButton(page).click();
  await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
  // Cards take taps once the deal has landed.
  await expect(page.getByText('已翻開 0 / 5')).toBeVisible();
  await page.waitForTimeout(800);
  await stage(page).locator('.cx-slot').first().click();
  await expect(page.getByText('已翻開 1 / 5')).toBeVisible();
  await page.getByRole('button', { name: '全部翻開' }).click();
  await expect(stage(page)).toHaveAttribute('data-phase', 'results', { timeout: 10_000 });
  await expect(page.getByText(/其中 5 張是新收藏/)).toBeVisible();
  const first = await resultNames(page);
  expect(first.length).toBe(5);
  expect(new Set(first).size).toBe(5);
  expect(Object.keys((await stored(page)).entries).length).toBe(5);

  await page.getByRole('button', { name: '再開一包' }).click();
  await expect(stage(page)).toHaveAttribute('data-phase', /preparing|opening|reveal/);
  await page.getByRole('button', { name: '跳過' }).click();
  await expect(stage(page)).toHaveAttribute('data-phase', 'results');
  const doc = await stored(page);
  expect(doc.draws.length).toBe(2);
  const total = Object.values(doc.entries as Record<string, { quantity: number }>).reduce((n, e) => n + e.quantity, 0);
  expect(total).toBe(10);

  await page.locator('.cx-stage').getByRole('link', { name: '收藏冊' }).click();
  await expect(page).toHaveURL(/\/collection$/);
  const owned = Object.keys(doc.entries).length;
  await expect(page.locator('.bk__stats strong').first()).toHaveText(String(owned), { timeout: 30_000 });

  await page.reload();
  await expect(page.locator('.bk__stats strong').first()).toHaveText(String(owned), { timeout: 30_000 });
  expect((await stored(page)).draws.length).toBe(2);
  expect(errors).toEqual([]);
});

test('skipping the animation does not change what was drawn', async ({ page }) => {
  await page.goto('/gacha');
  await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
  for (const when of ['preparing', 'reveal']) {
    const before = Object.keys((await stored(page))?.entries ?? {});
    await openButton(page).click();
    // The pack is drawn and stored on the tap, before any animation frame.
    const drawn = Object.keys((await stored(page)).entries).filter(id => !before.includes(id));
    if (when === 'reveal') await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
    await page.getByRole('button', { name: '跳過' }).click();
    await expect(stage(page)).toHaveAttribute('data-phase', 'results');
    const shown = await stage(page).locator('.cx-slot').evaluateAll(els => els.map(e => e.getAttribute('data-card-id')));
    expect(shown.filter(id => !before.includes(id!)).sort()).toEqual(drawn.sort());
    expect(shown.length).toBe(5);
    await page.getByRole('button', { name: '回到卡包' }).click();
  }
});

test('a double tap opens one pack and writes once', async ({ page }) => {
  await page.goto('/gacha');
  await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
  await openButton(page).dblclick();
  await page.getByRole('button', { name: '跳過' }).click();
  await expect(stage(page)).toHaveAttribute('data-phase', 'results');
  const doc = await stored(page);
  expect(doc.draws.length).toBe(1);
  expect(Object.keys(doc.entries).length).toBe(5);
});

test('reduced motion and keyboard: no rotation, Enter flips, results are announced', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/gacha');
  await expect(openButton(page)).toBeEnabled({ timeout: 30_000 });
  await openButton(page).focus();
  await page.keyboard.press('Enter');
  await expect(stage(page)).toHaveAttribute('data-phase', 'reveal', { timeout: 10_000 });
  await expect(stage(page).locator('.cx-slot').first()).toBeFocused({ timeout: 5_000 });
  await page.keyboard.press('Enter');
  await expect(page.getByText('已翻開 1 / 5')).toBeVisible();
  const transform = await stage(page).locator('.inner').first().evaluate(el => getComputedStyle(el).transform);
  expect(transform).toBe('none');
  for (let i = 1; i < 5; i++) {
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
  }
  await expect(stage(page)).toHaveAttribute('data-phase', 'results', { timeout: 10_000 });
  await expect(page.locator('.cx-sr')).toContainText('結果：');
  await page.keyboard.press('Escape');
  await expect(stage(page)).toHaveCount(0);
});

for (const [width, height] of [[375, 667], [390, 844], [1024, 768]]) {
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
  });
}
