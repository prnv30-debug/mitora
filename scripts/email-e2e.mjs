import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { setTimeout as sleep } from 'node:timers/promises';

if (!process.env.DATABASE_URL && fs.existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required (or .env.local)');
  process.exit(1);
}
const databaseUrl = new URL(process.env.DATABASE_URL);
if (!['localhost', '127.0.0.1', '[::1]'].includes(databaseUrl.hostname)) {
  console.error(`Refusing to run destructive email E2E against non-local database: ${databaseUrl.hostname}`);
  process.exit(1);
}
if (!fs.existsSync('.next/BUILD_ID')) {
  console.error('No production build found. Run npm run build first.');
  process.exit(1);
}

const require = createRequire(import.meta.url);
const { Client: PgClient } = require('pg');
const db = new PgClient({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 15000,
  query_timeout: 20000,
  statement_timeout: 20000,
});

const RUN = Date.now().toString(36);
const TEST_EMAIL_LIKE = 'email-e2e-%';
const EMAIL_A = `email-e2e-${RUN}-a@example.test`;
const EMAIL_B = `email-e2e-${RUN}-b@example.test`;
const EMAIL_C = `email-e2e-${RUN}-c@example.test`;
const UNKNOWN_EMAIL = `email-e2e-${RUN}-nobody@example.test`;
const PASS = 'mitora-email-test-9x';
const NEW_PASS = 'mitora-reset-new-94x';
const CHANGED_PASS = 'mitora-change-pass-95x';
const TEST_API_KEY = 'test-email-key';

const emails = [];
let pass = 0;
let fail = 0;
let BASE = '';
let app;
let capture;
let serverLog = '';

function ok(name, cond, extra = '') {
  if (cond) {
    pass++;
    console.log('PASS', name);
  } else {
    fail++;
    console.log('FAIL', name, extra);
  }
}

function decode(s) {
  return s
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function formsOf(html) {
  return [...html.matchAll(/<form\b[^>]*>([\s\S]*?)<\/form>/g)].map((m) => m[1]);
}

function hiddenFields(formHtml) {
  const out = [];
  for (const m of formHtml.matchAll(/<input\b[^>]*>/g)) {
    const tag = m[0];
    if (!/type="hidden"/.test(tag)) continue;
    const name = /name="([^"]*)"/.exec(tag)?.[1];
    if (!name) continue;
    const value = /value="([^"]*)"/.exec(tag)?.[1] ?? '';
    out.push([decode(name), decode(value)]);
  }
  return out;
}

class Client {
  cookies = new Map();
  constructor(ip) {
    this.ip = ip;
  }
  async req(path, { method = 'GET', body, headers = {} } = {}) {
    const h = { 'x-forwarded-for': this.ip, ...headers };
    const ck = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (ck) h.cookie = ck;
    const res = await fetch(BASE + path, {
      method,
      body,
      headers: h,
      redirect: 'manual',
      signal: AbortSignal.timeout(30000),
    });
    for (const sc of res.headers.getSetCookie()) {
      const first = sc.split(';')[0];
      const i = first.indexOf('=');
      if (i < 0) continue;
      const k = first.slice(0, i);
      const v = first.slice(i + 1);
      if (!v || /max-age=0/i.test(sc)) this.cookies.delete(k);
      else this.cookies.set(k, v);
    }
    const text = await res.text();
    return { status: res.status, headers: res.headers, text, location: res.headers.get('location') ?? '' };
  }
}

async function pageForm(c, page, pick) {
  const r = await c.req(page);
  const forms = formsOf(r.text);
  let idx = 0;
  if (typeof pick === 'number') idx = pick;
  else if (typeof pick === 'function') idx = forms.findIndex(pick);
  else if (typeof pick === 'string') idx = forms.findIndex((f) => f.includes(pick));
  return { page: r, form: forms[idx] ?? '', idx, fields: forms[idx] ? hiddenFields(forms[idx]) : [] };
}

async function submit(c, page, pick, overrides = {}) {
  const { page: r, fields } = await pageForm(c, page, pick);
  if (!fields.length) return { status: r.status, text: r.text, location: '', missingForm: true };
  const fd = new FormData();
  for (const [k, v] of fields) {
    if (!Object.hasOwn(overrides, k)) fd.append(k, v);
  }
  for (const [k, v] of Object.entries(overrides)) fd.append(k, String(v));
  return c.req(page, { method: 'POST', body: fd, headers: { Accept: 'text/x-component', Origin: BASE } });
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

function tokenFrom(email, path) {
  const pattern = new RegExp(`/${path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\?token=([A-Za-z0-9_-]{20,200})`);
  const fromText = pattern.exec(email.text ?? '')?.[1];
  if (fromText) return fromText;
  const decodedHtml = decode(email.html ?? '');
  return pattern.exec(decodedHtml)?.[1] ?? '';
}

async function waitForEmail(predicate, after, timeout = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const found = emails.slice(after).find(predicate);
    if (found) return found;
    await sleep(40);
  }
  return null;
}

function sha256(value) {
  return createHash('sha256').update(value).digest('hex');
}

async function cleanup() {
  await db.query('DELETE FROM workspaces WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)', [TEST_EMAIL_LIKE]);
  await db.query('DELETE FROM users WHERE email LIKE $1', [TEST_EMAIL_LIKE]);
  await db.query('DELETE FROM rate_limits');
}

async function startApp(appPort, capturePort) {
  const child = spawn(
    process.execPath,
    ['node_modules/next/dist/bin/next', 'start', '-p', String(appPort), '-H', '127.0.0.1'],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'production',
        EMAIL_PROVIDER: 'resend',
        RESEND_API_KEY: TEST_API_KEY,
        EMAIL_FROM: 'test@mitora.test',
        EMAIL_FROM_NAME: 'Mitora Test',
        RESEND_API_URL: `http://127.0.0.1:${capturePort}/emails`,
        EMAIL_SITE_URL: `http://127.0.0.1:${appPort}`,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
  const collect = (chunk) => {
    serverLog += chunk.toString();
    if (serverLog.length > 50000) serverLog = serverLog.slice(-50000);
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);

  for (let i = 0; i < 120; i++) {
    try {
      const res = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(1000) });
      if (res.ok) return child;
    } catch {}
    if (child.exitCode !== null) break;
    await sleep(250);
  }
  throw new Error(`Next server did not start:\n${serverLog}`);
}

try {
  await db.connect();
  await cleanup();

  const capturePort = await freePort();
  const appPort = await freePort();
  BASE = `http://127.0.0.1:${appPort}`;
  capture = http.createServer((req, res) => {
    if (req.method !== 'POST' || req.url !== '/emails') {
      res.writeHead(404);
      res.end();
      return;
    }
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
      if (body.length > 1_000_000) req.destroy();
    });
    req.on('end', () => {
      try {
        const parsed = JSON.parse(body);
        emails.push({
          from: parsed.from,
          to: Array.isArray(parsed.to) ? parsed.to : [parsed.to],
          subject: parsed.subject,
          html: parsed.html,
          text: parsed.text,
          auth: req.headers.authorization,
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ id: `mock-${emails.length}` }));
      } catch {
        res.writeHead(400);
        res.end('bad json');
      }
    });
  });
  await new Promise((resolve) => capture.listen(capturePort, '127.0.0.1', resolve));
  app = await startApp(appPort, capturePort);

  let r = await new Client('10.97.0.1').req('/login');
  ok(
    'login shows forgot-password link when email is configured',
    r.status === 200 && r.text.includes('href="/forgot-password"') && r.text.includes('Forgot password?'),
    `status ${r.status}`,
  );
  r = await new Client('10.97.0.1').req('/forgot-password');
  ok(
    'forgot-password page renders email form',
    r.status === 200 && r.text.includes('name="email"') && r.text.includes('name="password"') === false,
    `status ${r.status}`,
  );

  const noise = new Client('10.97.0.2');
  const beforeUnknown = emails.length;
  r = await submit(noise, '/forgot-password', 0, { email: UNKNOWN_EMAIL });
  ok(
    'unknown reset request returns generic message',
    r.status === 200 && r.text.includes('If an account exists for that email'),
    `${r.status} ${r.text.slice(0, 200)}`,
  );
  await sleep(200);
  ok('unknown reset request sends no email', emails.length === beforeUnknown, `${emails.length} vs ${beforeUnknown}`);

  let limitedAt = -1;
  for (let i = 2; i <= 5; i++) {
    r = await submit(noise, '/forgot-password', 0, { email: UNKNOWN_EMAIL });
    if (r.text.includes('Too many password reset requests')) {
      limitedAt = i;
      break;
    }
  }
  ok('reset requests are rate limited per email', limitedAt === 4, `limitedAt=${limitedAt}`);

  const A = new Client('10.97.0.10');
  const beforeA = emails.length;
  r = await submit(A, '/register', 0, { name: 'Sec A', email: EMAIL_A, password: PASS });
  ok('registration succeeds with email delivery enabled', r.status === 303 && r.location.includes('/today'), `${r.status} ${r.location}`);
  const mailA = await waitForEmail((e) => e.to.includes(EMAIL_A), beforeA);
  ok('registration sends verification email', Boolean(mailA), `${emails.length} emails`);
  ok(
    'verification email uses configured sender, subject and auth',
    mailA?.from === 'Mitora Test <test@mitora.test>' &&
      mailA?.subject === 'Verify your Mitora email' &&
      mailA?.auth === `Bearer ${TEST_API_KEY}`,
    JSON.stringify({ from: mailA?.from, subject: mailA?.subject, auth: mailA?.auth }),
  );
  ok(
    'verification link uses configured app URL',
    (mailA?.text ?? '').includes(`${BASE}/verify-email?token=`),
    (mailA?.text ?? '').slice(0, 300),
  );
  const tokenA = tokenFrom(mailA ?? {}, 'verify-email');
  ok('verification token has 256-bit base64url shape', /^[A-Za-z0-9_-]{43}$/.test(tokenA), tokenA);

  const userA = (
    await db.query('SELECT id, email_verified_at, email_verification_required FROM users WHERE email = $1', [EMAIL_A])
  ).rows[0];
  ok(
    'new account requires verification before clicking the link',
    userA?.email_verification_required === true && userA?.email_verified_at === null,
    JSON.stringify(userA),
  );
  const tokensA = await db.query("SELECT token_hash FROM auth_tokens WHERE user_id = $1 AND purpose = 'verify'", [userA.id]);
  ok(
    'verification token is stored as a hash only',
    tokensA.rows.length === 1 && tokensA.rows[0].token_hash === sha256(tokenA) && tokensA.rows[0].token_hash !== tokenA,
    JSON.stringify(tokensA.rows),
  );

  r = await A.req(`/verify-email?token=${tokenA}`);
  ok(
    'verification page renders confirmation form',
    r.status === 200 && r.text.includes('name="token"') && r.text.includes('Verify email'),
    `status ${r.status}`,
  );
  const afterGetA = await db.query('SELECT count(*)::int AS n FROM auth_tokens WHERE token_hash = $1', [sha256(tokenA)]);
  ok('GET verification page does not consume token', afterGetA.rows[0]?.n === 1, JSON.stringify(afterGetA.rows[0]));

  r = await A.req('/today');
  ok(
    'unverified new account sees verification banner',
    r.status === 200 && r.text.includes('verify-banner') && r.text.includes('Verify your email'),
    `status ${r.status}`,
  );

  r = await submit(A, `/verify-email?token=${tokenA}`, 'name="token"');
  ok(
    'verification action succeeds',
    r.status === 303 && r.location.includes('/verify-email?done=1'),
    `${r.status} ${r.location} ${r.text.slice(0, 200)}`,
  );
  const userA2 = (
    await db.query('SELECT email_verified_at, email_verification_required FROM users WHERE id = $1', [userA.id])
  ).rows[0];
  const tokensAfterA = await db.query('SELECT count(*)::int AS n FROM auth_tokens WHERE user_id = $1', [userA.id]);
  ok(
    'verified account is marked verified and tokens removed',
    userA2?.email_verified_at !== null && userA2?.email_verification_required === false && tokensAfterA.rows[0]?.n === 0,
    JSON.stringify({ userA2, tokens: tokensAfterA.rows[0] }),
  );

  r = await A.req('/verify-email?done=1');
  ok(
    'verification done page shows success and Today link',
    r.status === 200 && r.text.includes('Email verified.') && r.text.includes('href="/today"'),
    `status ${r.status}`,
  );
  r = await A.req('/settings');
  ok(
    'verified account settings shows Verified and no resend button',
    r.status === 200 && r.text.includes('Verified') && !r.text.includes('Resend verification email') && !r.text.includes('verify-banner'),
    `status ${r.status}`,
  );
  r = await submit(new Client('10.97.0.15'), `/verify-email?token=${tokenA}`, 'name="token"');
  ok(
    'verification link is single-use',
    r.status === 200 && r.text.includes('This verification link is invalid or has expired'),
    `${r.status} ${r.text.slice(0, 200)}`,
  );

  const B = new Client('10.97.0.11');
  const beforeB = emails.length;
  const nameB = 'Sec B <b>bold</b>';
  r = await submit(B, '/register', 0, { name: nameB, email: EMAIL_B, password: PASS });
  ok('second registration succeeds', r.status === 303 && r.location.includes('/today'), `${r.status} ${r.location}`);
  const mailB1 = await waitForEmail((e) => e.to.includes(EMAIL_B), beforeB);
  ok('third-party name is HTML-escaped in verification email', Boolean(mailB1) && !mailB1.html.includes('<b>bold</b>') && mailB1.html.includes('&lt;b&gt;bold&lt;/b&gt;'), mailB1?.html?.slice(0, 500));
  const tokenB1 = tokenFrom(mailB1 ?? {}, 'verify-email');

  const beforeResendB = emails.length;
  r = await submit(B, '/settings', (f) => f.includes('Resend verification email'));
  ok(
    'settings resend sends a verification email',
    r.status === 200 && r.text.includes('Verification email sent'),
    `${r.status} ${r.text.slice(0, 200)}`,
  );
  const mailB2 = await waitForEmail((e) => e.to.includes(EMAIL_B), beforeResendB);
  const tokenB2 = tokenFrom(mailB2 ?? {}, 'verify-email');
  ok('resend issues a fresh token', Boolean(tokenB2) && tokenB2 !== tokenB1, `${tokenB1} / ${tokenB2}`);
  r = await submit(new Client('10.97.0.16'), `/verify-email?token=${tokenB1}`, 'name="token"');
  ok('resend invalidates the prior verification token', r.status === 200 && r.text.includes('This verification link is invalid or has expired'), `${r.status} ${r.text.slice(0, 200)}`);

  let resendLimited = false;
  for (let i = 0; i < 3; i++) {
    r = await submit(B, '/settings', (f) => f.includes('Resend verification email'));
    if (r.text.includes('Too many verification emails requested')) resendLimited = true;
  }
  ok('resends are rate limited after three in 15 minutes', resendLimited, `last: ${r.text.slice(0, 200)}`);

  const C = new Client('10.97.0.12');
  const beforeC = emails.length;
  r = await submit(C, '/register', 0, { name: 'Sec C', email: EMAIL_C, password: PASS });
  ok('reset-flow account registers', r.status === 303 && r.location.includes('/today'), `${r.status} ${r.location}`);
  await waitForEmail((e) => e.to.includes(EMAIL_C) && e.subject === 'Verify your Mitora email', beforeC);
  const userC = (
    await db.query('SELECT id, password_hash, email_verified_at FROM users WHERE email = $1', [EMAIL_C])
  ).rows[0];

  const beforeResetC = emails.length;
  r = await submit(C, '/forgot-password', 0, { email: EMAIL_C });
  ok('known reset request returns generic message', r.status === 200 && r.text.includes('If an account exists for that email'), `${r.status} ${r.text.slice(0, 200)}`);
  const mailResetC = await waitForEmail((e) => e.to.includes(EMAIL_C) && e.subject === 'Reset your Mitora password', beforeResetC);
  ok(
    'password reset email is delivered from configured sender',
    mailResetC?.from === 'Mitora Test <test@mitora.test>' &&
      mailResetC?.auth === `Bearer ${TEST_API_KEY}` &&
      (mailResetC?.text ?? '').includes(`${BASE}/reset-password?token=`),
    JSON.stringify({ from: mailResetC?.from, auth: mailResetC?.auth, text: (mailResetC?.text ?? '').slice(0, 200) }),
  );
  const tokenC = tokenFrom(mailResetC ?? {}, 'reset-password');
  ok('reset token has 256-bit base64url shape', /^[A-Za-z0-9_-]{43}$/.test(tokenC), tokenC);
  const resetRows = await db.query("SELECT token_hash FROM auth_tokens WHERE user_id = $1 AND purpose = 'reset'", [userC.id]);
  const rawInDb = await db.query('SELECT count(*)::int AS n FROM auth_tokens WHERE token_hash = $1', [tokenC]);
  ok(
    'reset token is stored as a hash only',
    resetRows.rows.length === 1 && resetRows.rows[0].token_hash === sha256(tokenC) && resetRows.rows[0].token_hash !== tokenC && rawInDb.rows[0]?.n === 0,
    JSON.stringify(resetRows.rows),
  );

  r = await C.req(`/reset-password?token=${tokenC}`);
  ok(
    'reset page renders password form',
    r.status === 200 && r.text.includes('name="password"') && r.text.includes('name="confirm"') && r.text.includes('name="token"'),
    `status ${r.status}`,
  );
  const resetAfterGet = await db.query('SELECT count(*)::int AS n FROM auth_tokens WHERE token_hash = $1', [sha256(tokenC)]);
  ok('GET reset page does not consume token', resetAfterGet.rows[0]?.n === 1, JSON.stringify(resetAfterGet.rows[0]));

  r = await submit(C, `/reset-password?token=${tokenC}`, 'name="token"', { password: NEW_PASS, confirm: 'different-password-xx' });
  ok('reset rejects mismatched confirmation', r.status === 200 && r.text.includes('Passwords do not match.'), `${r.status} ${r.text.slice(0, 200)}`);
  r = await submit(C, `/reset-password?token=${tokenC}`, 'name="token"', { password: 'short', confirm: 'short' });
  ok('reset enforces password policy', r.status === 200 && r.text.includes('Password must be at least 10 characters.'), `${r.status} ${r.text.slice(0, 200)}`);
  const resetStillValid = await db.query('SELECT count(*)::int AS n FROM auth_tokens WHERE token_hash = $1', [sha256(tokenC)]);
  ok('failed reset validation does not consume token', resetStillValid.rows[0]?.n === 1, JSON.stringify(resetStillValid.rows[0]));

  r = await submit(C, `/reset-password?token=${tokenC}`, 'name="token"', { password: NEW_PASS, confirm: NEW_PASS });
  ok('valid reset updates password and redirects to login', r.status === 303 && r.location.includes('/login?reset=1'), `${r.status} ${r.location} ${r.text.slice(0, 200)}`);
  const userC2 = (
    await db.query(
      'SELECT password_hash, email_verified_at, email_verification_required FROM users WHERE id = $1',
      [userC.id],
    )
  ).rows[0];
  const sessionsC = await db.query('SELECT count(*)::int AS n FROM sessions_auth WHERE user_id = $1', [userC.id]);
  const tokensC = await db.query('SELECT count(*)::int AS n FROM auth_tokens WHERE user_id = $1', [userC.id]);
  ok(
    'reset changes password and confirms email ownership',
    userC2?.password_hash !== userC.password_hash &&
      userC2?.email_verified_at !== null &&
      userC2?.email_verification_required === false &&
      sessionsC.rows[0]?.n === 0 &&
      tokensC.rows[0]?.n === 0,
    JSON.stringify({ passwordChanged: userC2?.password_hash !== userC.password_hash, verified: userC2?.email_verified_at !== null, sessions: sessionsC.rows[0], tokens: tokensC.rows[0] }),
  );

  r = await C.req('/settings');
  ok(
    'reset invalidates existing sessions',
    r.status >= 300 && r.status < 400 && r.location.includes('/login'),
    `${r.status} ${r.location}`,
  );
  r = await submit(new Client('10.97.0.20'), `/reset-password?token=${tokenC}`, 'name="token"', { password: NEW_PASS, confirm: NEW_PASS });
  ok('reset link is single-use', r.status === 200 && r.text.includes('This password reset link is invalid or has expired'), `${r.status} ${r.text.slice(0, 200)}`);

  const loginClient = new Client('10.97.0.21');
  r = await submit(loginClient, '/login', 0, { email: EMAIL_C, password: PASS });
  ok('old password no longer works', r.status === 200 && r.text.includes('Invalid email or password.'), `${r.status} ${r.text.slice(0, 200)}`);
  r = await submit(loginClient, '/login', 0, { email: EMAIL_C, password: NEW_PASS });
  ok('new password logs in', r.status === 303 && r.location.includes('/today'), `${r.status} ${r.location}`);
  r = await new Client('10.97.0.22').req('/login?reset=1');
  ok('login page explains the password was updated', r.status === 200 && r.text.includes('Password updated. Sign in with your new password.'), `${r.status}`);

  const beforeChange = emails.length;
  r = await submit(new Client('10.97.0.23'), '/forgot-password', 0, { email: EMAIL_C });
  const mailBeforeChange = await waitForEmail((e) => e.to.includes(EMAIL_C) && e.subject === 'Reset your Mitora password', beforeChange);
  const tokenBeforeChange = tokenFrom(mailBeforeChange ?? {}, 'reset-password');
  r = await submit(loginClient, '/settings', 'name="currentPassword"', {
    currentPassword: NEW_PASS,
    password: CHANGED_PASS,
    confirm: CHANGED_PASS,
  });
  const afterChangeSettings = await loginClient.req('/settings');
  ok(
    'signed-in password change succeeds and keeps the current session',
    r.status === 200 &&
      (r.text.includes('"ok":true') || r.text.includes('Password updated.')) &&
      afterChangeSettings.status === 200 &&
      afterChangeSettings.text.includes(EMAIL_C),
    `${r.status} ${r.text.slice(0, 200)} settings=${afterChangeSettings.status}`,
  );
  const tokensAfterChange = await db.query('SELECT count(*)::int AS n FROM auth_tokens WHERE user_id = $1', [userC.id]);
  r = await submit(new Client('10.97.0.24'), `/reset-password?token=${tokenBeforeChange}`, 'name="token"', {
    password: 'mitora-change-reset-95x',
    confirm: 'mitora-change-reset-95x',
  });
  ok(
    'signed-in password change invalidates outstanding reset token',
    tokensAfterChange.rows[0]?.n === 0 && r.status === 200 && r.text.includes('This password reset link is invalid or has expired'),
    `tokens=${tokensAfterChange.rows[0]?.n} ${r.status} ${r.text.slice(0, 200)}`,
  );
  const changedLoginClient = new Client('10.97.0.25');
  r = await submit(changedLoginClient, '/login', 0, { email: EMAIL_C, password: NEW_PASS });
  ok('old password fails after signed-in password change', r.status === 200 && r.text.includes('Invalid email or password.'), `${r.status} ${r.text.slice(0, 200)}`);
  r = await submit(changedLoginClient, '/login', 0, { email: EMAIL_C, password: CHANGED_PASS });
  ok('new password logs in after signed-in password change', r.status === 303 && r.location.includes('/today'), `${r.status} ${r.location}`);

  const beforeExpired = emails.length;
  r = await submit(new Client('10.97.0.30'), '/forgot-password', 0, { email: EMAIL_C });
  const mailExpired = await waitForEmail((e) => e.to.includes(EMAIL_C) && e.subject === 'Reset your Mitora password', beforeExpired);
  const tokenExpired = tokenFrom(mailExpired ?? {}, 'reset-password');
  await db.query("UPDATE auth_tokens SET expires_at = now() - interval '1 minute' WHERE user_id = $1 AND purpose = 'reset'", [userC.id]);
  r = await submit(new Client('10.97.0.31'), `/reset-password?token=${tokenExpired}`, 'name="token"', { password: 'mitora-expired-pass-11', confirm: 'mitora-expired-pass-11' });
  ok('expired reset tokens are rejected', r.status === 200 && r.text.includes('This password reset link is invalid or has expired'), `${r.status} ${r.text.slice(0, 200)}`);

  r = await new Client('10.97.0.40').req(`/reset-password?token=${'x'.repeat(43)}`);
  ok('token-bearing reset page is noindex', r.status === 200 && /<meta name="robots" content="noindex, nofollow"/.test(r.text), `status ${r.status}`);
} catch (err) {
  fail++;
  console.error('SCRIPT ERROR', err);
  if (serverLog) console.error('SERVER LOG\n' + serverLog);
} finally {
  try {
    await cleanup();
  } catch (err) {
    console.error('cleanup failed', err);
  }
  try {
    capture?.close();
    if (app?.exitCode === null) {
      const exited = new Promise((resolve) => app.once('exit', resolve));
      app.kill('SIGTERM');
      await Promise.race([exited, sleep(3000)]);
      if (app.exitCode === null) app.kill('SIGKILL');
    }
    await db.end();
  } catch {}
  console.log(`\nRESULT pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
}
