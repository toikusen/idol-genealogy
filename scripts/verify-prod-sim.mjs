// pnpm run verify:prod-sim [-- --skip-build]
// Production build (with prerender) → `wrangler pages dev` on 127.0.0.1 → e2e/prod-sim.spec.ts with
// Playwright (Chrome, 1440 and 390 wide) → summary. Reads production data only; needs no secrets.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';

const PORT = process.env['PROD_SIM_PORT'] ?? '8792';
const HOST = `127.0.0.1:${PORT}`;
const OUT = resolve('prod-sim-results');
const DIST = 'dist/idol-genealogy/browser';
const started = Date.now();

const run = (cmd, args, env = {}) =>
  spawnSync(cmd, args, { stdio: 'inherit', env: { ...process.env, ...env } }).status ?? 1;

const isUp = () => fetch(`http://${HOST}/`, { headers: { host: 'idolmaps.com' }, redirect: 'manual' }).then(() => true, () => false);

if (await isUp()) {
  console.error(`Something is already listening on ${HOST}; stop it or set PROD_SIM_PORT.`);
  process.exit(1);
}

if (!process.argv.includes('--skip-build')) {
  console.log('▶ production build (prerender included)');
  if (run('pnpm', ['run', 'build']) !== 0) process.exit(1);
}
if (!existsSync(DIST) || !existsSync('prerender-routes.txt')) {
  console.error(`Missing ${DIST} or prerender-routes.txt; run without --skip-build.`);
  process.exit(1);
}

rmSync(OUT, { recursive: true, force: true });
console.log(`▶ wrangler pages dev ${DIST} on ${HOST}`);
// --compatibility-date: wrangler 4.93's runtime supports up to 2026-05-25 (docs/collection/launch.md).
const server = spawn('npx', ['wrangler', 'pages', 'dev', DIST, '--port', PORT, '--ip', '127.0.0.1',
  '--compatibility-date=2026-05-25'], { stdio: 'ignore', detached: true });
const stop = () => { try { process.kill(-server.pid); } catch { /* already gone */ } };
process.on('SIGINT', () => { stop(); process.exit(130); });

let status = 1;
try {
  let up = false;
  for (let i = 0; i < 120 && !up; i++) {
    up = await isUp();
    if (!up) await new Promise(r => setTimeout(r, 500));
  }
  if (!up) throw new Error('wrangler pages dev did not start within 60 s');
  console.log('▶ playwright e2e/prod-sim.spec.ts');
  status = run('npx', ['playwright', 'test', 'e2e/prod-sim.spec.ts', '--reporter=list'], {
    E2E_BASE_URL: 'http://idolmaps.com', // keeps playwright.config.ts from starting ng serve
    PROD_SIM_HOST: HOST,
    PROD_SIM_OUT: OUT,
  });
} catch (e) {
  console.error(String(e));
} finally {
  stop();
}

const rows = existsSync(`${OUT}/results.jsonl`)
  ? readFileSync(`${OUT}/results.jsonl`, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l))
  : [];
const pages = rows.filter(r => r.kind === 'page');
const routes = rows.filter(r => r.kind === 'route');
const count = list => `${list.filter(r => r.ok).length} passed, ${list.filter(r => !r.ok).length} failed`;

console.log('\n── prod-sim summary ──');
console.log(`core pages:       ${count(pages)}`);
for (const p of pages) console.log(`  ${p.ok ? '✓' : '✗'} ${p.device.padEnd(7)} ${p.name.padEnd(6)} ${p.path}  ${p.screenshot}`);
for (const p of pages.filter(p => !p.ok && p.errors.length)) console.log(`    ${p.device} ${p.name}: ${p.errors.join('\n      ')}`);
console.log(`prerender routes: ${count(routes)}`);
for (const r of routes.filter(r => !r.ok)) console.log(`  ✗ ${r.path}: ${r.loop ? 'redirect loop' : `status ${r.status}`} via ${r.chain.join(' → ')}`);
console.log(`screenshots:      ${OUT}`);
console.log(`elapsed:          ${Math.round((Date.now() - started) / 1000)} s`);
console.log(status === 0 ? 'RESULT: PASS' : 'RESULT: FAIL');
process.exit(status === 0 ? 0 : 1);
