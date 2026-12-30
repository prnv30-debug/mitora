# Mitora — Training Ledger

A full-stack training log built log-first. Sign in, start a workout, pick any
exercise from the full library and log sets — no plan required. Progress tracks
every exercise you log with e1RM trends and weekly hard-set volume. Structured
blocks remain optional: run written mesocycles yourself with weekly RIR
targets and deterministic progression.

**Live:** https://mitora-weld.vercel.app

**Mobile:** installable PWA plus a Capacitor native shell for Google Play and the App Store. Native apps load the live production site, so web updates ship without a store release. See [STORE.md](STORE.md) for store setup and submission steps.

## Stack

- Next.js 16 (App Router, server actions, Turbopack) + React 19 + TypeScript
- PostgreSQL via `pg` (Neon in production, Marketplace-provisioned through Vercel)
- Cookie sessions with bcrypt (cost 12) password hashing (`mitora_session`, httpOnly, Secure, SameSite=Lax), per-device active-session metadata, and optional TOTP two-factor authentication with single-use recovery codes
- Zod validation on server actions and the set-log API; Postgres-backed rate limits
- Optional Sentry-compatible error monitoring via server-only `SENTRY_DSN`, with redacted, bounded reports and same-origin client error ingestion
- Nonce-based Content Security Policy (`src/proxy.ts`) and strict security headers
- Installable PWA: web app manifest, icons, offline fallback, install prompt in Settings, and a service worker that never caches private pages or API data
- Capacitor 9 native shell (`mobile/`) for Android (AAB) and iOS (IPA), loading the live production URL with native splash, status bar, back handling, Android signing config, and iOS privacy manifest
- Hand-written CSS design system (no UI framework); fonts Archivo / Barlow Condensed / JetBrains Mono

## Features

- **Today** — one Start/Resume workout action, all-time and seven-day readouts, recent workouts, and an optional plan card when a block is active
- **Units, offline logging & rest alerts** — kg/lb setting converts every display and input (data stays in kg); sets logged while offline queue on the device and sync when the network returns; rest timer can play a sound, vibrate, and send a web or native local notification
- **Workout (freeform)** — start a workout and pick from the built-in and custom exercise library with search and muscle filters; log sets with previous-session defaults, auto-extending rows, rest timer, PR toast, plate calculator, per-exercise notes, optional session note, finish or discard
- **Workout (planned)** — live set logging (`/api/log-set`), previous-exposure column, rest timer with alerts, PR toast, undo set, plate calculator, per-exercise notes, session notes, finish with progression applied
- **Repeat workout** — filed freeform or planned workouts offer a Repeat workout action that starts a new quick workout with the same exercises
- **Progression engine** — +1 step when every set hits rep max at target RIR, hold reps/load otherwise, −5% after two consecutive misses; final week is a deload (display −5%, no load change)
- **Plan (optional)** — personal block library, block detail with weekly RIR curve, volume per muscle, builder with Push/Pull/Legs, Upper/Lower and Full body templates, kg or lb loads, custom exercises, safe in-place editing for unused blocks, rename-only editing for blocks in use, duplicate block, activate a block for yourself (retires the prior active block)
- **Progress** — workout counts and tonnage, weekly hard-set volume per muscle, exercise picker with e1RM chart and best estimate for every logged exercise, personal-records table, body-weight log and history, tracked-exercise and workout history tables
- **Landing** — dark performance-console story page with sample ledger, protocol rules, receipts, and sample table
- **Auth** — register atomically creates an isolated personal workspace with zero plans, sessions or sample history; accounts can log a freeform workout immediately and build and activate plans later; passwords require 10+ characters and reject common choices; login/logout is rate limited per IP, account and pair; signed-in password changes work without an email provider and sign out other sessions; optional email verification (24-hour single-use link) and password reset (30-minute single-use link, invalidates all sessions) activate when an email provider is configured; optional TOTP two-factor authentication (authenticator QR/manual key, 10-minute setup, 6-digit login challenge with replay protection, 8 hashed single-use recovery codes) works without any external service
- **Settings** — profile summary with email verification status and resend, weight unit (kg/lb), rest alert toggle and notification permission, custom exercise library, signed-in password change (requires current password, rate limited, rotates this session and revokes other sessions and outstanding auth links), TOTP two-factor setup/disable, active-session list with friendly browser/OS labels and individual, current, or all-other sign-out, Install app section with platform-specific instructions, CSV export of every logged set (`/api/export`), self-serve account deletion confirmed by email and current password (removes owned workspaces and all user data)
- **Installable app & stores** — `/manifest.webmanifest`, 192/512/maskable/Apple icons, standalone mode with safe-area support, offline screen (`/offline`), network-only pages so updates go live immediately, public account-deletion page (`/account-deletion`), store icons/feature graphic in `store/assets/`, and Capacitor Android/iOS projects in `mobile/`
- **Error monitoring (optional)** — when `SENTRY_DSN` is set, Next request errors, React error boundaries, and browser window errors/unhandled rejections are sent to Sentry with emails, credentials, secret-like values, and query data redacted and field lengths capped; without a DSN all hooks are no-ops
- **Legal** — privacy policy, terms of use, and public account-deletion instructions, linked from landing, auth, and footers

## Local development

Requires Node 22+ and a PostgreSQL instance.

```bash
npm install
echo 'DATABASE_URL=postgresql://<user>@127.0.0.1:5432/mitora' > .env.local
npm run db:migrate   # applies db/schema.sql idempotently
npm run dev          # http://localhost:3000
```

The schema is also applied on server boot via `src/instrumentation.ts`
(`ensureSchema`), and built-in exercises are seeded lazily. Expired auth rows
are deleted on boot, on login, and daily by the cleanup job described below.

### Email delivery (optional)

Password reset and email verification UI stays hidden until an email provider is
configured. Set these server-only variables locally or in Vercel, then redeploy:

| Variable | Notes |
| --- | --- |
| `EMAIL_PROVIDER` | `resend` or `brevo` (optional if exactly one provider key is set) |
| `RESEND_API_KEY` or `BREVO_API_KEY` | Provider API key; never commit it |
| `EMAIL_FROM` | Bare, provider-verified sender address, e.g. `you@gmail.com` |
| `EMAIL_FROM_NAME` | Optional display name, default `Mitora` |
| `EMAIL_SITE_URL` | Optional canonical app URL for links; defaults to `SITE_URL` |

Resend's shared `onboarding@resend.dev` sender only delivers to the Resend
account owner until a domain is verified; arbitrary recipients require a
verified domain. Brevo's free tier supports verifying a single sender address.
When configured, new accounts require verification, password recovery is shown
on `/login`, and existing accounts can verify from Settings. Auth tokens are
random 256-bit values stored only as SHA-256 hashes, single-use, and expire in
30 minutes (reset) or 24 hours (verification).

### Error monitoring (optional)

Runtime error monitoring uses a Sentry-compatible DSN and stays off until
`SENTRY_DSN` is set. Add it as a server-only variable in Vercel, then redeploy:

| Variable | Notes |
| --- | --- |
| `SENTRY_DSN` | HTTPS Sentry project DSN (`https://<public-key>@<host>/<project-id>`); server-only, never `NEXT_PUBLIC_` |

Server errors are captured through Next.js `onRequestError` instrumentation.
React error boundaries and browser `window.error` / `unhandledrejection`
handlers post sanitized reports same-origin to `/api/client-errors`, which
accepts JSON up to 8 KiB and returns `204`. With monitoring enabled, the route
is limited to 20 reports per 10 minutes per IP before forwarding to Sentry; with
no valid DSN it validates the request and returns `204` without external calls.
Reported fields are length-capped and emails, credentials, secret-like values,
and query parameter values are redacted; request headers, cookies, user IDs,
IP addresses, and query strings are not sent to Sentry. Delivery uses a 2.5
second timeout and failures are swallowed so monitoring never blocks a request.
The app does not upload source maps or session replays.

### Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` / `npm start` | Production build / serve |
| `npm run lint` | ESLint |
| `npm test` | Progression, TOTP, device-session, and monitoring unit tests (`node --test`, 23 tests) |
| `npm run test:security` | Security E2E against a local server (208 checks; destructive, localhost only) |
| `npm run test:csp` | 74-check header/CSP/nonce, PWA manifest/service-worker/icon, plus headless Chrome hydration and console check |
| `npm run test:email` | 49-check email auth E2E on an isolated local server with a mocked Resend API (requires `npm run build`; local DB only) |
| `npm run store:assets` | Regenerate PWA icons, store graphics, and Android/iOS native icons and splash images |
| `npm run db:migrate` | Apply `db/schema.sql` |
| `npm run db:cleanup` | Delete expired sessions, auth tokens, 2FA challenges, and old rate-limit rows |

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
`/api/health` reports database connectivity. `/api/export` returns your logged
sets as CSV. Expired auth sessions are pruned on boot and on login.

### Scheduled auth cleanup

`vercel.json` schedules `/api/cron/cleanup` every day at 03:00 UTC. The route
requires `Authorization: Bearer $CRON_SECRET`; Vercel sends it automatically
when the server-only `CRON_SECRET` variable is set. Without `CRON_SECRET` the
route returns `401` and deletes nothing. You can also run the same cleanup
anytime with `npm run db:cleanup`. The job deletes expired rows from
`sessions_auth`, `auth_tokens`, and `two_factor_challenges`, plus rate-limit
rows older than one day. It never touches user, workout, or plan data.

## Scaling

1. **App servers:** Vercel adds serverless instances as traffic grows. The app
   keeps no required state in memory: sessions, auth tokens, 2FA challenges,
   and rate limits live in Postgres, so several instances work together.
2. **Database connections:** serverless functions open many short connections.
   Use your provider's pooled connection string for `DATABASE_URL` (for example
   the Neon pooler) and the direct connection only for `db:migrate`. Set
   `PGPOOL_MAX` to a small number per instance behind a pooler (default 10).
3. **Migrations:** run `npm run db:migrate` against the direct database URL
   before each production deploy. The boot-time `ensureSchema` fallback still
   applies missing tables safely, but deploy-time migrations keep startup fast.
4. **Email delivery:** verify your own domain with Resend or Brevo and set
   `EMAIL_FROM`, `EMAIL_SITE_URL`, and the provider key. Shared test senders
   only reach the account owner.
5. **Database capacity:** Postgres is the first limit. Use indexes already in
   `db/schema.sql`, add a read replica for heavy read traffic, and keep Neon
   backups/point-in-time recovery on.
6. **Rate limits:** limits are shared through Postgres. If login or sign-up
   traffic becomes very high, move rate limits to a fast shared store such as
   Redis and keep Postgres for accounts and sessions.
7. **Password hashing:** bcrypt cost 12 uses CPU on purpose. If sign-in CPU
   becomes a bottleneck, add a dedicated auth service or more server capacity.
   Do not lower the cost to gain speed.
8. **Monitoring:** keep the uptime workflow on, set `SENTRY_DSN` for error
   reports, and check `/api/health` and Vercel function logs after changes.
9. **Cleanup and backups:** keep the daily cron job enabled (`CRON_SECRET` set)
   and take a manual Neon snapshot or `pg_dump` before schema changes.
10. **Secrets:** keep keys in Vercel environment variables and rotate database,
    email, `CRON_SECRET`, and signing secrets if they leak. See `RUNBOOK.md`.

SEO: `metadataBase` comes from `NEXT_PUBLIC_SITE_URL`, falling back to
`VERCEL_PROJECT_PRODUCTION_URL` (or localhost). `app/robots.ts`,
`app/sitemap.ts`, `app/icon.svg`, and `app/opengraph-image.tsx` (generated with
`next/og`) cover crawlers and social cards.

## CI

`.github/workflows/ci.yml` runs on pull requests and pushes against a Postgres 17
service container: `npm ci`, `npm audit --omit=dev --audit-level=high`, lint, unit
tests, `db:migrate`, production build, the security E2E, the CSP/browser check,
and the email auth E2E (which starts its own server and mock email endpoint).
`main` is protected by a ruleset: pull request required, the up-to-date `check`
status required, squash merges only, no force pushes or deletions. Actions are
pinned by SHA, workflows run with a read-only token (`permissions: contents: read`),
and the public repository has secret scanning with push protection and private
vulnerability reporting enabled. A separate scheduled `Uptime check` workflow
monitors production health and security headers.

## Security

Security reports: see [SECURITY.md](SECURITY.md) or the WhatsApp link in the app footer.

- **Access control** — every workspace, block, plan activation, session, set and export query is scoped to the signed-in user's own workspace or athlete id; plans are private to the account; block building, editing and activation require ownership of the workspace
- **Sessions & passwords** — bcrypt cost 12, dummy-hash comparison for unknown emails (no timing enumeration), session rotation on login and signed-in password change (current password verified, hash updated by a guarded transaction, all other sessions and auth tokens revoked), password policy rejects common passwords, repeated characters, simple sequences, and passwords matching the account name or email, random session cookies stored only as SHA-256 hashes (legacy sessions upgrade in place), httpOnly/Secure/SameSite=Lax cookie, expired-session cleanup, sanitized user-agent (capped 512 chars, never rendered raw) and throttled last-seen timestamps for the Settings device list; session revocation is scoped to the signed-in user
- **Two-factor authentication (TOTP)** — optional per-account TOTP (RFC 6238 SHA-1, 6 digits, 30-second period, ±1-step window with last-used-step replay guard); setup requires the current password, expires in 10 minutes, renders a server-generated QR/manual key, and returns 8 SHA-256-hashed single-use recovery codes once; password login creates a short-lived hash-only challenge (`mitora_2fa`) and never a full session until a TOTP or recovery code succeeds; five failed attempts lock a challenge, challenges expire after 10 minutes, and disable requires the current password plus an authenticator or recovery code and clears recovery codes and outstanding challenges; password resets keep 2FA enabled and clear pending setup/challenges
- **Rate limiting** — atomic Postgres upsert (`rate_limits`, hashed keys) on register, login (IP + account + pair), password-reset requests (IP + email), reset/verification consumption and resends, signed-in password changes, 2FA setup/enable/disable and verification (IP + account), block building, block editing/renaming, plan activation, set logging, export, account deletion, and enabled client-error reports (20 per 10 minutes per IP); per-instance memory fallback if the DB is unreachable
- **Error monitoring** — optional server-only `SENTRY_DSN`; server reports contain sanitized error/route metadata, and browser reports are accepted only same-origin as JSON up to 8 KiB with schema/sanitization checks; request headers, cookies, user/workspace identifiers, IPs, and query strings are excluded, while emails, credentials, secret-like values, and query values are redacted and field lengths capped; Sentry delivery times out after 2.5 seconds and never surfaces to users; browser reporting dedupes for 10 seconds and caps concurrent requests at 4
- **Email auth** — optional Resend/Brevo delivery; 256-bit reset/verification tokens stored only as SHA-256 hashes, single-use and expiring (30 min / 24 h); reset links require POST confirmation, invalidate every session, and mark email ownership verified; reset requests return a generic response; verification resends are rate limited; templates HTML-escape user names
- **Headers & CSP** — nonce-based `script-src 'strict-dynamic'` CSP generated per request in `src/proxy.ts`; HSTS, frame denial, nosniff, COOP/CORP, referrer and permissions policies in `next.config.ts`; `/sw.js` is served no-cache at root scope, and the service worker keeps pages and API calls network-only (it caches only the offline page, icons, and immutable static assets)
- **API hardening** — `/api/log-set` checks Origin/`Sec-Fetch-Site` and JSON content type, verifies session ownership, accepts exactly one of `prescriptionId` (planned session, capped to prescribed sets) or `sessionExerciseId` (freeform session, exercise must belong to the session), and rejects edits to finished sessions; export neutralises CSV formula injection and supports freeform rows
- **Supply chain** — Dependabot for npm and GitHub Actions, pinned Action SHAs with repository-enforced SHA pinning, read-only CI token, `npm audit --omit=dev` in CI (`0 vulnerabilities`), secret scanning + push protection, private vulnerability reporting, and a protected `main` branch
- **Regression tests** — `scripts/security-e2e.mjs` (208 checks for log-first onboarding/account isolation, freeform picker/logging/finish/discard, repeat workouts, per-plan progression, concurrent session starts, analytics and export, optional plan builder/activation/duplication/editing/rename locking, cross-user plan isolation, signed-in password change policy/session rotation/token revocation, active-session labels/IDOR/revoke/bulk sign-out, TOTP setup/expiry/enable/replay/recovery-code/exhaustion/disable flows, hashed session tokens, auth, IDOR, rate limits, API origin/content/body checks, client-error endpoint origin/content-type/size/validation checks, export safety, account deletion), `scripts/email-e2e.mjs` (49 checks for reset/verification tokens, single-use/expiry, delivery, escaping, resend/session revocation and signed-in password change), `scripts/csp-check.mjs` (74 checks: header/nonce checks across public/auth/legal/offline pages, manifest/service-worker/icon checks, plus hydration/console checks in headless Chrome), and unit tests for progression, TOTP, device labels, unit conversion, plate calculation, and monitoring redaction/delivery (34) all run in CI

Operational notes: secrets stay in Vercel env vars (`.env*` is gitignored); rotate `DATABASE_URL` or email provider keys if they ever leak. See [RUNBOOK.md](RUNBOOK.md) for deploy, rollback, backup/restore, credential rotation and incident procedures. Neon Free includes automatic 6-hour instant restore (longer windows are paid); manual `pg_dump` backups and restore drills are documented in the runbook. Password reset and email verification activate once email delivery is configured; optional TOTP two-factor authentication is fully self-contained, and optional error monitoring activates once `SENTRY_DSN` is configured.

## Structure

- `db/schema.sql` — canonical schema
- `scripts/migrate.mjs`, `scripts/cleanup.mjs` — migration runner and expired-auth cleanup
- `src/lib/cleanup.ts`, `src/app/api/cron/cleanup/route.ts` — scheduled cleanup logic and protected cron route (set `CRON_SECRET`)
- `scripts/security-e2e.mjs`, `scripts/email-e2e.mjs`, `scripts/csp-check.mjs` — security, email auth, and CSP/PWA regression suites
- `scripts/generate-store-assets.mjs` — generates PWA, Play Store, App Store, Android, and iOS icons and splash images (`npm run store:assets`)
- `mobile/` — Capacitor native shell (Android Gradle project, iOS Xcode/SPM project, live production URL, signing template, privacy manifest)
- `store/assets/` — store icon, feature graphic, and splash artwork
- `STORE.md` — Play Store and App Store listing copy, privacy/data-safety answers, build and submission checklist
- `RUNBOOK.md` — deploy/rollback, backup/restore, secrets rotation, incident checklist
- `src/lib/db.ts` — pool, query helpers, transactions, `ensureSchema`
- `src/lib/engine/` — pure progression engine and tests
- `src/lib/{auth,actions,queries,seed,program,format,rate-limit,contact,site,email,email-auth,totp,device,monitoring,client-monitoring}.ts` — data, server actions, helpers (including TOTP/recovery codes, device labels, and redacted error monitoring)
- `src/proxy.ts` — per-request CSP nonce
- `src/instrumentation.ts`, `src/instrumentation-client.ts` — schema initialization, server request error capture, and browser global error listeners
- `src/app/workout/[sessionId]/` — planned logger plus freeform exercise picker, dynamic set logger, discard flow, rest timer and PR toast
- `src/app/` — pages (including forgot/reset password, verify email, `/login/2fa`, `/settings/2fa`, `/offline`, `/account-deletion`), error boundaries, legal pages, PWA manifest, OG/robots/sitemap, and route handlers (`api/{log-set,health,export,client-errors}`)
- `public/sw.js`, `public/icons/` — service worker and PWA icons
- `src/app/globals.css` — design system (app, landing `.lp-*`, legal)
- `src/components/` — shell, legal layout, PWA registration, install prompt
