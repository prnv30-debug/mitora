# Mitora — Training Ledger

A full-stack training log and mesocycle planner. Athletes run written blocks with
weekly RIR targets; the app applies a deterministic progression protocol to
prescribed loads after every finished session. Coaches manage a roster, build
blocks in a builder, assign them, and track adherence.

**Live:** https://mitora-weld.vercel.app

## Stack

- Next.js 16 (App Router, server actions, Turbopack) + React 19 + TypeScript
- PostgreSQL via `pg` (Neon in production, Marketplace-provisioned through Vercel)
- Cookie sessions with bcrypt password hashing (`mitora_session`, httpOnly, SameSite=Lax)
- Zod validation on server actions and the set-log API
- Hand-written CSS design system (no UI framework); fonts Archivo / Barlow Condensed / JetBrains Mono

## Features

- **Today** — current block week, RIR target, session ledger, start/skip session
- **Workout** — live set logging (`/api/log-set`), previous-exposure column, rest timer, PR toast, undo set, session notes, finish with progression applied
- **Progression engine** — +1 step when every set hits rep max at target RIR, hold reps/load otherwise, −5% after two consecutive misses; final week is a deload (display −5%, no load change)
- **Plan** — block library, block detail with weekly RIR curve, volume per muscle, builder, assign to any workspace member (retires prior active assignment in that workspace)
- **Progress** — adherence stats, weekly hard-set volume per muscle, e1RM sparklines, session history
- **Coach** — workspace roster with adherence, invite code, workspace create/join
- **Landing** — dark performance-console story page with sample ledger, protocol rules, receipts, and sample table
- **Auth** — register seeds a demo workspace, a 5-week Hypertrophy Block A with 22 built-in exercises, and three weeks of completed history (9 sessions, week 4 in progress); login/logout with per-IP rate limiting
- **Settings** — profile summary, CSV export of every logged set (`/api/export`), self-serve account deletion (removes owned workspaces and all user data)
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

`.github/workflows/ci.yml` runs on pushes to `main` and pull requests against a
Postgres 17 service container: `npm ci`, lint, unit tests, `db:migrate`, and
production build.

## Structure

- `db/schema.sql` — canonical schema
- `scripts/migrate.mjs` — migration runner
- `src/lib/db.ts` — pool, query helpers, transactions, `ensureSchema`
- `src/lib/engine/` — pure progression engine and tests
- `src/lib/{auth,actions,queries,seed,program,format,rate-limit,contact,site}.ts` — data, server actions, helpers
- `src/app/` — pages, legal pages, OG/robots/sitemap, and route handlers (`api/{log-set,health,export}`)
- `src/app/globals.css` — design system (app, landing `.lp-*`, legal)
- `src/components/` — shell, legal layout
