# Mitora — Training Ledger

A full-stack training log and mesocycle planner. Athletes run written blocks with
weekly RIR targets; the app applies a deterministic progression protocol to
prescribed loads after every finished session. Coaches manage a roster, build
blocks in a builder, assign them, and track adherence.

**Live:** https://mitora-weld.vercel.app

## Stack

- Next.js 16 (App Router, server actions, Turbopack) + React 19 + TypeScript
- PostgreSQL via `pg` (Neon in production, Marketplace-provisioned through Vercel)
- Cookie sessions with bcrypt (cost 12) password hashing (`mitora_session`, httpOnly, Secure, SameSite=Lax)
- Zod validation on server actions and the set-log API; Postgres-backed rate limits
- Nonce-based Content Security Policy (`src/proxy.ts`) and strict security headers
- Hand-written CSS design system (no UI framework); fonts Archivo / Barlow Condensed / JetBrains Mono

## Features

- **Today** — current block week, RIR target, session ledger, start/skip session
- **Workout** — live set logging (`/api/log-set`), previous-exposure column, rest timer, PR toast, undo set, session notes, finish with progression applied
- **Progression engine** — +1 step when every set hits rep max at target RIR, hold reps/load otherwise, −5% after two consecutive misses; final week is a deload (display −5%, no load change)
- **Plan** — block library, block detail with weekly RIR curve, volume per muscle, builder, assign to any workspace member (retires prior active assignment in that workspace)
- **Progress** — adherence stats, weekly hard-set volume per muscle, e1RM sparklines, session history
- **Coach** — workspace roster with adherence, invite code, workspace create/join
- **Landing** — dark performance-console story page with sample ledger, protocol rules, receipts, and sample table
- **Auth** — register seeds a demo workspace, a 5-week Hypertrophy Block A with 22 built-in exercises, and three weeks of completed history (9 sessions, week 4 in progress); passwords require 10+ characters and reject common choices; login/logout is rate limited per IP, account and pair
- **Settings** — profile summary, CSV export of every logged set (`/api/export`), self-serve account deletion confirmed by email and current password (removes owned workspaces and all user data)
- **Legal** — privacy policy and terms of use, linked from landing, auth, and footers

## Local development

Requires Node 22+ and a PostgreSQL instance.

```bash
npm install
echo 'DATABASE_URL=postgresql://<user>@127.0.0.1:5432/mitora' > .env.local
npm run db:migrate   # applies db/schema.sql idempotently
npm run dev          # http://localhost:3000
```

The schema is also applied on server boot via `src/instrumentation.ts`
(`ensureSchema`), and built-in exercises are seeded lazily.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` / `npm start` | Production build / serve |
| `npm run lint` | ESLint |
| `npm test` | Progression engine tests (`node --test`, 7 tests) |
| `npm run test:security` | 57-check security E2E against a local server (destructive, localhost only) |
| `npm run test:csp` | Header/CSP/nonce checks plus headless Chrome hydration and console check |
| `npm run db:migrate` | Apply `db/schema.sql` |

## Deploying

Production runs on Vercel with a Neon Postgres resource from the Vercel
Marketplace (`DATABASE_URL` is injected into all environments).

```bash
vercel link
vercel integration accept-terms neon --yes
vercel integration add neon --name mitora-db
vercel env pull --environment=production .env.prod.local
node --env-file=.env.prod.local scripts/migrate.mjs
vercel deploy --prod
```

`next.config.ts` traces `db/schema.sql` into the server bundles so runtime
schema checks work in serverless functions, and sets security headers
(nosniff, frame deny, referrer policy, permissions policy, HSTS).
`/api/health` reports database connectivity. `/api/export` returns the signed-in
athlete's sets as CSV. Expired auth sessions are pruned on boot and on login.

SEO: `metadataBase` comes from `NEXT_PUBLIC_SITE_URL`, falling back to
`VERCEL_PROJECT_PRODUCTION_URL` (or localhost). `app/robots.ts`,
`app/sitemap.ts`, `app/icon.svg`, and `app/opengraph-image.tsx` (generated with
`next/og`) cover crawlers and social cards.

## CI

`.github/workflows/ci.yml` runs on pull requests and pushes against a Postgres 17
service container: `npm ci`, `npm audit --omit=dev --audit-level=high`, lint, unit
tests, `db:migrate`, production build, the security E2E and the CSP/browser check.
`main` is protected by a ruleset: pull request required, the up-to-date `check`
status required, squash merges only, no force pushes or deletions. Actions are
pinned by SHA, workflows run with a read-only token (`permissions: contents: read`),
and the public repository has secret scanning with push protection and private
vulnerability reporting enabled. A separate scheduled `Uptime check` workflow
monitors production health and security headers.

## Security

Security reports: see [SECURITY.md](SECURITY.md) or the WhatsApp link in the app footer.

- **Access control** — every workspace, block, assignment, session, set and export query is scoped to the signed-in user's membership or athlete id; role checks require `coach` for building/assigning blocks and hide emails/invite codes from athletes
- **Sessions & passwords** — bcrypt cost 12, dummy-hash comparison for unknown emails (no timing enumeration), session rotation on login, httpOnly/Secure/SameSite=Lax cookie, expired-session cleanup
- **Rate limiting** — atomic Postgres upsert (`rate_limits`, hashed keys) on register, login (IP + account + pair), invite joins, block building, assignment, set logging, export and account deletion; per-instance memory fallback if the DB is unreachable
- **Headers & CSP** — nonce-based `script-src 'strict-dynamic'` CSP generated per request in `src/proxy.ts`; HSTS, frame denial, nosniff, COOP/CORP, referrer and permissions policies in `next.config.ts`
- **API hardening** — `/api/log-set` checks Origin/`Sec-Fetch-Site` and JSON content type, verifies prescription ownership, caps `setIndex` to the prescribed sets and rejects edits to finished sessions; export neutralises CSV formula injection
- **Supply chain** — Dependabot for npm and GitHub Actions, pinned Action SHAs with repository-enforced SHA pinning, read-only CI token, `npm audit --omit=dev` in CI (`0 vulnerabilities`), secret scanning + push protection, private vulnerability reporting, and a protected `main` branch
- **Regression tests** — `scripts/security-e2e.mjs` (57 checks for auth, IDOR/roles, rate limits, API origin/content checks, export safety, account deletion) and `scripts/csp-check.mjs` (headers, nonce coverage, hydration/console in headless Chrome) run in CI

Operational notes: secrets stay in Vercel env vars (`.env*` is gitignored); rotate `DATABASE_URL` if it ever leaks. See [RUNBOOK.md](RUNBOOK.md) for deploy, rollback, backup/restore, credential rotation and incident procedures. Neon Free includes automatic 6-hour instant restore (longer windows are paid); manual `pg_dump` backups and restore drills are documented in the runbook. Password reset, email verification, 2FA and error monitoring require external providers/account actions.

## Structure

- `db/schema.sql` — canonical schema
- `scripts/migrate.mjs` — migration runner
- `scripts/security-e2e.mjs`, `scripts/csp-check.mjs` — security regression suites
- `RUNBOOK.md` — deploy/rollback, backup/restore, secrets rotation, incident checklist
- `src/lib/db.ts` — pool, query helpers, transactions, `ensureSchema`
- `src/lib/engine/` — pure progression engine and tests
- `src/lib/{auth,actions,queries,seed,program,format,rate-limit,contact,site}.ts` — data, server actions, helpers
- `src/proxy.ts` — per-request CSP nonce
- `src/app/` — pages, legal pages, OG/robots/sitemap, and route handlers (`api/{log-set,health,export}`)
- `src/app/globals.css` — design system (app, landing `.lp-*`, legal)
- `src/components/` — shell, legal layout
