# IdolGenealogy

A community-driven database for Japanese idol groups — tracking members, groups, companies, and their genealogical connections over time.

## What It Does

- Browse idol members with career timelines, group affiliations, and SNS links
- Explore group-to-group genealogy through interactive graph visualizations
- View company rosters and their group histories
- Submit and review member/group data proposals (community editing with admin approval)
- Birthdays, "wanted" data gaps, and contributor tracking

## Tech Stack

| Layer | Tech |
|---|---|
| Framework | Angular 19 (SSR + prerender) |
| Backend | Supabase (PostgreSQL + Auth + Storage) |
| Hosting | Netlify |
| Styling | Tailwind CSS |
| Charts | Custom D3-based graph components |

## Pages

| Route | Description |
|---|---|
| `/` | Home — recent updates, birthdays |
| `/members` | Full member list |
| `/member/:id` or `/@handle` | Member detail page |
| `/group/:id` | Group detail + genealogy graph |
| `/company/:id` | Company page |
| `/wanted` | Data gaps the community wants filled |
| `/contributors` | Community contributors |
| `/guide` | Contribution guide |
| `/my-contributions` | Logged-in user's proposal history |
| `/admin` | Admin panel (role-gated) |

## Development

```bash
npm install
ng serve
```

Open http://localhost:4200

See [SETUP.md](./SETUP.md) for Supabase configuration and deployment instructions.

### Production-simulation check (`verify:prod-sim`)

PR CI (`.github/workflows/ci.yml`) only type-checks, unit-tests and builds. It never goes through
Cloudflare Pages' asset server, `public/_redirects` or the production-host rules in
`functions/_middleware.ts`, so a redirect loop like the 2026-12-03 `/gacha` one passes it.

Run this locally **before merging anything that touches routes, `_redirects`, `_middleware.ts`,
prerender or the build, and before a release**; attach the summary to the ticket:

```bash
pnpm run verify:prod-sim                 # build + check, about 70 s on an M-series Mac
pnpm run verify:prod-sim -- --skip-build # reuse the last dist/ and prerender-routes.txt
```

It takes the shared heavy-work lock first (team rule 2026-12-03): `mkdir`
`~/vjflow.worktrees/lyric-vj/out/.heavy-lock` (`HEAVY_LOCK` to change; skipped with a note if its
parent directory does not exist). If the lock is taken, or the 1-minute load average is above 12,
it prints `waiting for heavy lock` and retries every 10 s; it never skips or fails on it. The lock
is held through build, wrangler and Playwright and removed at the end or on Ctrl-C, only by the
run that created it. Then it runs `pnpm build` (prerender included), serves `dist/` with `wrangler pages dev` on
`127.0.0.1:8792` (`PROD_SIM_PORT` to change; the launch.md checks use 8790–8791) and runs
`e2e/prod-sim.spec.ts` with Playwright in the installed Google Chrome, sending every request with the production `Host: idolmaps.com`:

- Home, the first prerendered member page, the first venue page and `/gacha`, at 1440 and 390 wide:
  HTTP 200, no redirect loop, no console error, `h1` visible.
- Every route in `prerender-routes.txt`: 200 at the same URL, no redirect.

Screenshots and `results.jsonl` go to `prod-sim-results/` (gitignored); the summary at the end lists
passes, failures and screenshot paths. It reads production data (public key from
`environment.ts`, no secrets) but must not write it: the view-counter and related-click RPCs
(`increment_view`, `log_related_click`) are answered locally, any other Supabase write (PATCH, PUT,
DELETE, or a POST to a table under `/rest/v1/`) is aborted and fails the test, and the service
worker is blocked so every request goes through that interception. Login-only pages (`/login`, `/my-favorites`, `/my-contributions`,
`/upload-plan`, `/admin`) are not covered. It is not in GitHub CI because it needs production data
and a browser.

## Contributing

Data corrections and additions go through the proposal system — login with Google and submit edits from any member or group page. Admin users review and approve proposals.
