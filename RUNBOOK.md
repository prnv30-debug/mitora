# Mitora Operations Runbook

Production: https://mitora-weld.vercel.app · GitHub: `prnv30-debug/mitora` · Database: Neon Postgres via Vercel Marketplace.

## Deploy and verify

`main` is protected by an active ruleset: changes must land through a pull request with the up-to-date `check` status, squash merges only, and no force pushes or branch deletion (applies to admins too).

```bash
git status && git log --oneline -3
npm ci && npm run lint && npm test && npm run build
git checkout -b <branch>
git add <files> && git commit -m "<message>"
git push -u origin <branch>
gh pr create --fill
# wait for the PR's "check" job, then:
gh pr merge --squash --delete-branch
git checkout main && git pull --ff-only origin main
vercel deploy --prod --yes
```

If the CLI output looks truncated, confirm with `vercel ls` (latest production deployment should be `Ready`) and:

```bash
curl -sI https://mitora-weld.vercel.app/ | grep -iE 'content-security-policy|strict-transport|cross-origin|x-frame|x-content'
curl -s -o /dev/null -w '%{http_code}\n' https://mitora-weld.vercel.app/api/health
curl -s -o /dev/null -w '%{http_code}\n' https://mitora-weld.vercel.app/.well-known/security.txt
```

Every deployment must show `Content-Security-Policy` with a per-request nonce and all page scripts nonced.

### Rollback

Prefer the Vercel dashboard → project → Deployments → previous Ready production deployment → **Promote to Production** (or `vercel rollback`). Do not roll back across a schema change without checking the old code still works against the current database.

## Database backups and restore

The Neon resource is on the **Free** plan. Free includes automatic instant restore (PITR) with a fixed 6-hour history window (capped at 1 GB of change history) and 1 manual snapshot; it has no scheduled snapshots and no longer history window. Longer windows and backup schedules require a paid Neon plan and can only be changed in Neon/Vercel Storage. Create the single manual snapshot in the Neon console before risky schema work.

For a free recovery point outside Neon's 6-hour window, keep a local logical backup. The client major version must match Neon's server (currently PostgreSQL 18; Homebrew `postgresql@17` fails with `server version mismatch`):

```bash
mkdir -p backups && chmod 700 backups
PG18=/opt/homebrew/opt/postgresql@18/bin
"$PG18/pg_dump" "$DATABASE_URL" --format=custom --no-owner --no-privileges --file="backups/mitora-$(date +%Y%m%d-%H%M).dump"
chmod 600 backups/mitora-*.dump
"$PG18/pg_restore" --list backups/mitora-YYYYMMDD-HHMM.dump | tail -5
```

Restore drill (always restore to a scratch database or Neon branch first, never over production):

```bash
dropdb --if-exists -h 127.0.0.1 mitora_restore_check
createdb -h 127.0.0.1 mitora_restore_check
/opt/homebrew/opt/postgresql@18/bin/pg_restore --no-owner --no-privileges -h 127.0.0.1 -d mitora_restore_check backups/mitora-YYYYMMDD-HHMM.dump
psql -h 127.0.0.1 -d mitora_restore_check -c 'SELECT count(*) FROM users; SELECT count(*) FROM workspaces;'
dropdb -h 127.0.0.1 mitora_restore_check
```
The restore drill passed on 2026-12-19 (1 user, 1 workspace, 22 exercises, 1 mesocycle, 1 session, matching production at dump time). To inspect a restored copy in the app, create `mitora_restore`, restore into it, then run `DATABASE_URL=postgresql://127.0.0.1/mitora_restore npm run db:migrate` and `DATABASE_URL=postgresql://127.0.0.1/mitora_restore PORT=3100 npm run start`.

Sign in on the restored copy and check ledger/settings. For a production restore, use Neon's restore/branch feature, verify the branch, then point Vercel's `DATABASE_URL` at the restored branch and redeploy. A restore rolls back data written after the backup, so snapshot or pause writes first.

Production hygiene check (values should match expectations; test accounts should never remain):

```sql
SELECT count(*) FROM users;
SELECT count(*) FROM workspaces;
SELECT count(*) FROM rate_limits;
```

Local test suites clean up their own `sec-e2e-%` / `email-e2e-%` users, owned workspaces, auth tokens, 2FA/challenges, and local rate-limit rows. Destructive test scripts refuse any non-local `BASE` or database host.

## Tests

```bash
npm test                              # progression, TOTP, device-session and monitoring unit tests (23)
npm run build                         # required before email E2E
npm run test:email                    # 49 email-auth checks; starts its own server + mock Resend endpoint
# with a local production server running on :3000:
BASE=http://127.0.0.1:3000 npm run test:security   # 208 access-control/rate-limit/2FA/session/API/client-error checks
BASE=http://127.0.0.1:3000 npm run test:csp        # 74 header/CSP/PWA/hydration checks (including auth pages)
```

CI runs all of the above on every push and PR. `test:csp` skips the browser half if Chrome/Chromium is unavailable, but still checks headers, CSP, and nonced scripts. `test:email` never calls a real email provider and refuses a non-local `DATABASE_URL`.

## PWA, Play Store, and App Store

The web app is an installable PWA. Users can install it from Chrome (Android/desktop) or Safari (iOS) using **Settings → Install app**. The service worker (`public/sw.js`) caches only the offline page, icons, and immutable static assets; all pages and `/api/*` requests stay network-only, so deploys go live on the next open. `/sw.js` must stay `no-cache` and at root scope (set in `next.config.ts`).

The native shell is in `mobile/` (Capacitor 9) and loads `https://mitora-weld.vercel.app` directly. Production web deploys update both native apps immediately; store releases are only needed for native changes or version bumps. Full listing copy, signing steps, and store checklists are in [STORE.md](STORE.md).

- Regenerate all icons, splash screens, and store graphics with `npm run store:assets`.
- Android release builds need Android Studio/SDK 37 plus a JDK required by AGP 9.4.1. Put upload key details in `mobile/android/keystore.properties` (gitignored; template in `keystore.properties.example`) and run `cd mobile/android && ./gradlew bundleRelease`.
- iOS builds need macOS with Xcode and the Apple Developer Program. Run `cd mobile && npx cap sync ios`, open `mobile/ios/App/App.xcodeproj`, set a signing team, archive, and upload to App Store Connect. `PrivacyInfo.xcprivacy` and `ITSAppUsesNonExemptEncryption=false` are already included.
- Before submitting, create a dedicated review account in production and put its credentials only in the private review fields of Play Console/App Store Connect. Create store screenshots on real devices or simulators (required sizes are listed in STORE.md).
- If the production domain changes, update `server.url` and `allowNavigation` in `mobile/capacitor.config.json`, run `cd mobile && npx cap sync`, and release a new shell.
- The public account-deletion URL required by Play is `https://mitora-weld.vercel.app/account-deletion`.

## Email auth delivery and keys

Password reset and email verification activate automatically when `EMAIL_FROM` and a provider key are set in the environment; no code change is needed.

| Variable | Value |
| --- | --- |
| `EMAIL_PROVIDER` | `resend` or `brevo` (optional if exactly one key is present) |
| `RESEND_API_KEY` / `BREVO_API_KEY` | Provider API key (secret) |
| `EMAIL_FROM` | Verified bare sender address |
| `EMAIL_FROM_NAME` | Optional sender name (default `Mitora`) |
| `EMAIL_SITE_URL` | Optional public app URL for links (defaults to `NEXT_PUBLIC_SITE_URL`, Vercel production URL, or localhost) |

Resend's account currently has no verified domain, and the provided key is send-only. `onboarding@resend.dev` only delivers to the Resend account owner (`pranavm24bcs0126@iiitkottayam.ac.in`); arbitrary recipients require a verified domain, which is a user/domain action. A free Brevo account with a verified single sender (for example a Gmail address) is an alternative without a custom domain. Do not enable production reset/verification UI with a sender that cannot reach users. After adding env vars in Vercel, redeploy.

Reset links expire after 30 minutes, verification links after 24 hours; both are single-use, stored only as SHA-256 hashes, and only consumed by POST. Resetting a password deletes all sessions and marks the email verified. Verification resends are limited to 3 per 15 minutes per account; reset requests to 3 per 15 minutes per email and 5 per 15 minutes per IP.

Signed-in password changes are available from Settings even when email delivery is not configured. They require the current password, reject reusing it, are limited to 10 attempts per hour per account, delete every session and outstanding reset/verification token, and issue a fresh session cookie to the current browser.

TOTP two-factor authentication is available from Settings → Two-factor authentication with any authenticator app; it needs no external service or env vars. Recovery codes are shown once at enrollment and stored hashed. If a user loses both their authenticator and recovery codes, an operator can reset 2FA for that account (after identity verification) with:

```sql
UPDATE users
SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_used_step = NULL,
    totp_pending_secret = NULL, totp_pending_expires_at = NULL
WHERE email = '<user-email>';
DELETE FROM recovery_codes
WHERE user_id = (SELECT id FROM users WHERE email = '<user-email>');
DELETE FROM two_factor_challenges
WHERE user_id = (SELECT id FROM users WHERE email = '<user-email>');
```

Active sessions can be reviewed and revoked individually or in bulk from Settings. If a device is lost, revoke its session there; if no session is available, `DELETE FROM sessions_auth WHERE user_id = (SELECT id FROM users WHERE email = '<user-email>');` signs that account out everywhere. TOTP setup codes expire after 10 minutes; failed setup can be restarted from Settings.

If an email key leaks: revoke/rotate it at the provider, update the Vercel env var, redeploy, and `DELETE FROM auth_tokens;` to invalidate any outstanding links.

## Error monitoring (optional)

Application exception monitoring uses a Sentry-compatible DSN and stays fully disabled when unset. To enable it, create a Sentry project, add `SENTRY_DSN` as a server-only Vercel environment variable (`https://<public-key>@<host>/<project-id>`), and redeploy. Keep the DSN server-only; do not prefix it with `NEXT_PUBLIC_`.

Server errors are sent through Next.js request instrumentation, and browser errors/React error boundaries post to the same-origin `/api/client-errors` route. The route accepts JSON up to 8 KiB and, when monitoring is enabled, limits clients to 20 reports per 10 minutes per IP. Reports omit request headers, cookies, user/workspace IDs, IPs, and query strings; emails, credentials, secret-like values, and query values are redacted; field lengths are capped. Delivery has a 2.5-second timeout and failures are swallowed, so Sentry outages or bad credentials cannot break app requests and are not retried. The client dedupes reports for 10 seconds and caps in-flight posts at 4. No source maps or session replays are uploaded.

Verify on a preview deployment (never by causing real production errors): trigger a controlled server and browser error, confirm both appear redacted in the Sentry project, and confirm alerts are configured. With no DSN, `/api/client-errors` returns `204` after validation and makes no external request. To disable monitoring, remove `SENTRY_DSN` from Vercel and redeploy. If the Sentry key is abused, rotate the client key in Sentry, update `SENTRY_DSN`, and redeploy; also review Vercel function logs for unrelated failures because monitoring transport errors are intentionally silent.

## Scheduled auth cleanup

`vercel.json` runs `/api/cron/cleanup` daily at 03:00 UTC. Set a long random `CRON_SECRET` in Vercel production (server-only) and redeploy. Vercel sends `Authorization: Bearer $CRON_SECRET` with the cron request; without the variable or with a wrong header the route returns `401`. The job deletes expired `sessions_auth`, `auth_tokens`, and `two_factor_challenges` rows plus `rate_limits` rows older than one day.

Check it manually after a deploy (use the real secret from Vercel, never commit it):

```bash
curl -s -H "Authorization: Bearer $CRON_SECRET" https://mitora-weld.vercel.app/api/cron/cleanup
# {"ok":true,"deleted":{"sessions":0,"tokens":0,"challenges":0,"rateLimits":0}}
curl -s -o /dev/null -w '%{http_code}\n' https://mitora-weld.vercel.app/api/cron/cleanup   # 401
```

You can also run the same cleanup against a database URL with `npm run db:cleanup`. This only removes expired auth rows; it never deletes users, workouts, or plans.

## Scaling

- **Connections:** use the provider's pooled connection string for `DATABASE_URL` in Vercel and the direct URL only for `npm run db:migrate`. Set `PGPOOL_MAX` small (1-3) behind a pooler. The app already reuses one pool per instance and works across multiple instances because sessions, tokens, and rate limits live in Postgres.
- **Migrations:** run `npm run db:migrate` before each production deploy. `ensureSchema` on boot still adds missing tables as a safe fallback.
- **Database:** Neon is the first limit as traffic grows. Keep the schema indexes, add a read replica if dashboards get slow, and stay on a paid Neon plan for longer restore history and scheduled backups.
- **Email:** verify a sending domain in Resend or Brevo so links work for all users, set `EMAIL_FROM` and `EMAIL_SITE_URL`, then redeploy.
- **Rate limits:** Postgres-backed limits work for many instances. At very high login traffic, move limits to a shared fast store such as Redis.
- **CPU:** bcrypt cost 12 is intentional. Scale server capacity or move auth to a dedicated service before lowering the cost.
- **Monitoring:** keep the uptime workflow, set `SENTRY_DSN` for errors, and watch `/api/health`, Vercel function logs, and the daily cleanup response.

## Secrets and sessions

- Only `DATABASE_URL`, optional non-secret site URL configuration, email provider settings, `CRON_SECRET`, and optional `SENTRY_DSN` live in Vercel env vars. TOTP 2FA and active-session management need no external keys. `.env*`, `backups/`, and `*.dump` are gitignored.
- If the database URL leaks: rotate the role password in Neon (or create a new role/database branch), update `DATABASE_URL` in Vercel production, redeploy, and revoke old credentials.
- Force logout every account (compromise response): `DELETE FROM sessions_auth;`
- Invalidate outstanding 2FA login challenges: `DELETE FROM two_factor_challenges;`
- Invalidate all outstanding password-reset/verification links: `DELETE FROM auth_tokens;`
- Clear throttling after an incident/load test: `DELETE FROM rate_limits;`
- To remove a demo/test user safely, delete workspaces they own first, then the user row (`sessions_auth`, `auth_tokens`, and memberships cascade). Never delete the production owner account.
- Revoke Vercel/Neon/GitHub tokens if a laptop or token is lost; rotate email provider keys and the Sentry DSN client key when configured.

## Incident checklist

1. Confirm scope and preserve evidence: Vercel logs (`vercel logs --deployment <deployment-url> --since 24h`), Neon logs, and database rows before changing data.
2. Contain: rotate the DB credential, revoke leaked tokens, force logout (`DELETE FROM sessions_auth`), and if needed roll back the deployment.
3. Fix the root cause with a regression test (add it to `scripts/security-e2e.mjs` so CI enforces it).
4. Deploy through green CI and re-run health/header checks.
5. If personal data was accessed or destroyed, follow the Privacy Policy and notify affected users as required.

## Free monitoring

`.github/workflows/uptime.yml` runs every 30 minutes (and on demand) against production: `/api/health`, CSP/HSTS/frame/nosniff headers, and `security.txt`. A failed run notifies the repository owner through GitHub Actions; the uptime workflow uses no external monitoring accounts or secrets. Application exception monitoring is independently optional and activates when `SENTRY_DSN` is set (see above).

Vercel's free Firewall layer has automatic DDoS mitigations/active mitigations on, and the built-in default alert rule notifies the team owner of high-severity alerts. Managed Bot Protection is left **Off**: setting it to Challenge returned `429` to non-browser checks and would break this workflow; custom WAF features may require Pro.

## Manual hardening still owned by the account holder

- Enable 2FA on GitHub, Vercel, and Neon (account UI only; cannot be turned on via CLI/API).
- Neon Free's 6-hour instant restore is automatic; take a manual snapshot (1 allowed) or local `pg_dump` before risky changes. Longer PITR windows and scheduled snapshots are paid-plan features.
- Create a Sentry project, set `SENTRY_DSN` in Vercel, and configure error alerts.
- Configure a sender that can reach arbitrary users for password reset and email verification: verify a domain in Resend, or create a free Brevo account and verify a single sender address, then set the env vars above and redeploy. The Resend key currently held is restricted/send-only and has no verified domain.
- `CRON_SECRET` is set in Vercel production; rotate it if it leaks, then redeploy.
