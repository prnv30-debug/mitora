# Security Policy

Mitora holds training logs and account details. Reports are taken seriously.

## Reporting a vulnerability

Message **Pranav on WhatsApp**: https://wa.me/919345562145 with the subject
"Security — Mitora", or open a private security advisory on the GitHub
repository if you have access.

Please include:

- What you found and the steps to reproduce it
- Which URL or feature is affected
- The impact you believe it has

Please **do not** open a public issue with exploit details, and do not test
against other people's accounts, workspaces, or data. Use your own account and
stop as soon as you confirm a finding.

## Scope

In scope: https://mitora-weld.vercel.app and the code in this repository.
Out of scope: denial-of-service/load testing, third-party providers (Vercel,
Neon), and social engineering.

## What to expect

We aim to acknowledge reports within a few days, fix confirmed issues as soon
as practical, and credit reporters who want it. There is no paid bounty.

## Security measures already in place

- Parameterised SQL only; no dynamic query construction
- Server-side ownership checks on every workspace, block, plan activation,
  session and set operation (blocks can only be built, edited, or activated
  inside the signed-in user's own workspace)
- HttpOnly, SameSite=Lax, Secure session cookies; bcrypt (cost 12) passwords
- Database-backed rate limits on login, registration, password-reset
  requests/consumption, verification resends, signed-in password changes,
  2FA setup/enable/disable and verification (IP + account), plan activation,
  set logging, exports, account deletion, and enabled client-error reports
  (20 per 10 minutes per IP) (hashed keys)
- Password-reset and email-verification links use random 256-bit tokens stored
  only as SHA-256 hashes, expire after 30 minutes / 24 hours, are single-use
  and only consumed by POST confirmation; password reset signs out every session
- Signed-in password changes verify the current password, update the hash in a
  guarded transaction, revoke every other session and outstanding auth token,
  and issue a fresh session to the current browser (rate limited to 10/hour)
- Optional TOTP two-factor authentication (RFC 6238, 6 digits, 30-second step,
  ±1-step verification window) requires the current password to begin setup,
  expires pending setup after 10 minutes, stores recovery codes only as
  SHA-256 hashes, and rejects TOTP replay using the last-used time step.
  Password login issues only a short-lived, hash-only challenge cookie until a
  TOTP or recovery code succeeds; five bad attempts exhaust the challenge and
  challenges expire after 10 minutes. Disabling requires the password plus an
  authenticator or recovery code; password resets preserve enabled 2FA.
- Active-session management stores sanitized user agents (bounded to 512
  characters, never rendered raw), throttled last-seen timestamps, and
  scopes individual, current, and all-other session revocation to the
  signed-in user and their current session token hash.
- Nonce-based Content Security Policy with `strict-dynamic`, HSTS,
  frame denial, nosniff, COOP/CORP and permissions policy
- Origin and content-type validation on mutating API routes
- Optional error monitoring uses a server-only `SENTRY_DSN`. Browser errors are
  posted same-origin to `/api/client-errors`, which enforces origin, JSON,
  an 8 KiB body cap, schema/sanitization checks, and a per-IP rate limit only
  when monitoring is enabled. Server/client events exclude request headers,
  cookies, user/workspace identifiers, IPs, and query strings; emails,
  credentials, secret-like values, and query values are redacted; fields are
  length-capped; and Sentry delivery times out after 2.5 seconds without
  blocking or surfacing errors. Browser reporting dedupes for 10 seconds and
  caps concurrent requests at 4.
- CSV export guarded against spreadsheet formula injection
- Dependabot, `npm audit` in CI, pinned GitHub Actions, and read-only CI token
