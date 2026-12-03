import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
// @ts-expect-error plain .mjs module without types
import { ENTITY_ROUTE_SAMPLES, STATIC_ROUTES } from './static-routes.mjs';

interface Rule { from: string; to: string; status: number }

const rules: Rule[] = readFileSync(new URL('../public/_redirects', import.meta.url), 'utf8')
  .split('\n')
  .map(line => line.trim())
  .filter(line => line && !line.startsWith('#'))
  .map(line => {
    const [from, to, status] = line.split(/\s+/);
    return { from, to, status: Number(status) };
  });

/** Same matching Pages does for the forms used here: literal segments and :placeholders. */
const matches = (pattern: string, path: string) => {
  const a = pattern.split('/');
  const b = path.split('/');
  return a.length === b.length && a.every((seg, i) => seg.startsWith(':') || seg === b[i]);
};

// Pages answers /<route> with a 308 to /<route>/ when the build has <route>/index.html, and the
// middleware strips the trailing slash again on production: without a 200 rewrite the page loops.
test('every prerendered route has a 200 rewrite to its trailing-slash directory', () => {
  const routes: string[] = [...STATIC_ROUTES, ...ENTITY_ROUTE_SAMPLES].filter((r: string) => r !== '/');
  const missing = routes.filter(route => {
    const rule = rules.find(r => matches(r.from, route));
    return !rule || rule.status !== 200 || rule.to !== `${rule.from}/`;
  });
  assert.deepEqual(missing, []);
});
