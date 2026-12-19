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

Backups/PITR are managed by Neon and depend on the current Neon plan. Check **Vercel → Storage → Neon → Backups** and the Neon console; enable point-in-time restore with retention you are comfortable with (longer retention may require a paid plan). This project's code cannot toggle provider backups.

Manual logical backup (treat the dump as sensitive; never commit it):

```bash
mkdir -p backups
pg_dump "$DATABASE_URL" --format=custom --no-owner --no-privileges --file="backups/mitora-$(date +%Y%m%d-%H%M).dump"
```

Restore drill (always restore to a scratch database or Neon branch first, never over production):

```bash
createdb mitora_restore
pg_restore --no-owner --no-privileges -d postgresql://127.0.0.1/mitora_restore backups/mitora-YYYYMMDD-HHMM.dump
DATABASE_URL=postgresql://127.0.0.1/mitora_restore npm run db:migrate
DATABASE_URL=postgresql://127.0.0.1/mitora_restore PORT=3100 npm run start
```

Sign in on the restored copy and check ledger/settings. For a production restore, use Neon's restore/branch feature, verify the branch, then point Vercel's `DATABASE_URL` at the restored branch and redeploy. A restore rolls back data written after the backup, so snapshot or pause writes first.

Production hygiene check (values should match expectations; test accounts should never remain):

```sql
SELECT count(*) FROM users;
SELECT count(*) FROM workspaces;
SELECT count(*) FROM rate_limits;
```

Local test suites clean up their own `sec-e2e-%` users, owned workspaces, and local rate-limit rows. Destructive test scripts refuse any non-local `BASE`.

## Tests

```bash
npm test                              # progression unit tests
# with a local production server running on :3000:
BASE=http://127.0.0.1:3000 npm run test:security   # 57 access-control/rate-limit/API checks
BASE=http://127.0.0.1:3000 npm run test:csp        # headers, nonce scripts, hydration, console
```

CI runs all of the above on every push and PR. `test:csp` skips the browser half if Chrome/Chromium is unavailable, but still checks headers, CSP, and nonced scripts.

## Secrets and sessions

- Only `DATABASE_URL` (and non-secret site URL configuration) live in Vercel env vars. `.env*`, `backups/`, and `*.dump` are gitignored.
- If the database URL leaks: rotate the role password in Neon (or create a new role/database branch), update `DATABASE_URL` in Vercel production, redeploy, and revoke old credentials.
- Force logout every account (compromise response): `DELETE FROM sessions_auth;`
- Clear throttling after an incident/load test: `DELETE FROM rate_limits;`
- To remove a demo/test user safely, delete workspaces they own first, then the user row (`sessions_auth` and memberships cascade). Never delete the production owner account.
- Revoke Vercel/Neon/GitHub tokens if a laptop or token is lost; rotate any keys used by future integrations.

## Incident checklist

1. Confirm scope and preserve evidence: Vercel logs (`vercel logs --deployment <deployment-url> --since 24h`), Neon logs, and database rows before changing data.
2. Contain: rotate the DB credential, revoke leaked tokens, force logout (`DELETE FROM sessions_auth`), and if needed roll back the deployment.
3. Fix the root cause with a regression test (add it to `scripts/security-e2e.mjs` so CI enforces it).
4. Deploy through green CI and re-run health/header checks.
5. If personal data was accessed or destroyed, follow the Privacy Policy and notify affected users as required.

## Free monitoring

`.github/workflows/uptime.yml` runs every 30 minutes (and on demand) against production: `/api/health`, CSP/HSTS/frame/nosniff headers, and `security.txt`. A failed run notifies the repository owner through GitHub Actions; there are no external monitoring accounts or secrets. Application exception monitoring still needs a Sentry DSN or similar provider.

## Manual hardening still owned by the account holder

- Enable 2FA on GitHub, Vercel, and Neon (account UI only; cannot be turned on via CLI/API).
- Confirm Neon PITR/backup retention and enable Vercel firewall/alerting if available on the plan.
- Create a Sentry project and provide a DSN for runtime error alerts.
- Provide an email provider (Resend/Postmark) before password reset and email verification are built.
