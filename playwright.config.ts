import { defineConfig } from '@playwright/test';

// E2E for the idolmaps COLLECTION main flow only (owner decision, 2026-12-03).
// Runs against a dev server: `npx ng serve --port 4320 --no-hmr`, or set E2E_BASE_URL.
// Uses the installed Google Chrome, so no browser download is needed.
// Production-like run (docs/collection/launch.md): `wrangler pages dev` on 8790, then
//   E2E_BASE_URL=http://idolmaps.com E2E_HOST_MAP=127.0.0.1:8790 npx playwright test
// so the middleware sees the production hostname and applies its production-only rules
// (e2e/collection.spec.ts proxies idolmaps.com requests to E2E_HOST_MAP with that Host header).
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  retries: 0,
  workers: 1,
  use: {
    baseURL: process.env['E2E_BASE_URL'] ?? 'http://localhost:4320',
    channel: 'chrome',
    viewport: { width: 390, height: 844 },
    // The site's service worker fetches past Playwright's routing, straight to the real idolmaps.com.
    serviceWorkers: process.env['E2E_HOST_MAP'] ? 'block' : 'allow',
  },
  webServer: process.env['E2E_BASE_URL'] ? undefined : {
    command: 'npx ng serve --port 4320 --no-hmr',
    url: 'http://localhost:4320/gacha',
    reuseExistingServer: true,
    timeout: 240_000,
  },
});
