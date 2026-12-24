import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';

const BASE = (process.env.BASE || 'http://localhost:3000').replace(/\/$/, '');
const base = new URL(BASE);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) {
  console.error(`Refusing to run destructive security E2E against non-local BASE: ${BASE}`);
  process.exit(1);
}
if (!process.env.DATABASE_URL && fs.existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}
if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL is required (or .env.local)');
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
await db.connect();

const RUN = Date.now().toString(36);
const TEST_EMAIL_LIKE = 'sec-e2e-%';
const EMAIL_A = `sec-e2e-${RUN}-a@example.test`;
const EMAIL_B = `sec-e2e-${RUN}-b@example.test`;
const EMAIL_C = `sec-e2e-${RUN}-c@example.test`;
const PASS = 'mitora-secure-test-9x';
const TODAY = new Date().toISOString().slice(0, 10);

let pass = 0, fail = 0;
function ok(name, cond, extra = '') {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra); }
}
function decode(s) {
  return s.replace(/&quot;/g, '"').replace(/&#x27;/g, "'").replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
}
function plainText(html) {
  return decode(html.replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ');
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
  constructor(ip) { this.ip = ip; }
  async req(path, { method = 'GET', body, headers = {} } = {}) {
    const h = { 'x-forwarded-for': this.ip, ...headers };
    const ck = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
    if (ck) h.cookie = ck;
    const res = await fetch(BASE + path, { method, body, headers: h, redirect: 'manual', signal: AbortSignal.timeout(30000) });
    for (const sc of res.headers.getSetCookie()) {
      const first = sc.split(';')[0];
      const i = first.indexOf('=');
      if (i < 0) continue;
      const k = first.slice(0, i), v = first.slice(i + 1);
      if (!v || /max-age=0/i.test(sc)) this.cookies.delete(k); else this.cookies.set(k, v);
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
  const { page: r, form, fields } = await pageForm(c, page, pick);
  if (!form) return { status: r.status, text: r.text, location: '', missingForm: true };
  const fd = new FormData();
  for (const [k, v] of fields) {
    if (!Object.hasOwn(overrides, k)) fd.append(k, v);
  }
  for (const [k, v] of Object.entries(overrides)) {
    if (Array.isArray(v)) for (const x of v) fd.append(k, String(x));
    else fd.append(k, String(v));
  }
  return c.req(page, { method: 'POST', body: fd, headers: { Accept: 'text/x-component', Origin: BASE } });
}
async function buildBlock(c, workspaceId, name, exerciseId) {
  const { fields } = await pageForm(c, '/plan/new', 'name="workspaceId"');
  const fd = new FormData();
  for (const [k, v] of fields) {
    if (['workspaceId', 'name', 'weeks', 'dayName', 'dayPayload'].includes(k)) continue;
    fd.append(k, v);
  }
  fd.append('workspaceId', workspaceId);
  fd.append('name', name);
  fd.append('weeks', '3');
  fd.append('dayName', 'Push');
  fd.append('dayPayload', JSON.stringify([
    { exerciseId, sets: 3, repMin: 6, repMax: 10, loadKg: 40, stepKg: 2.5, restSec: 150 },
  ]));
  const r = await c.req('/plan/new', { method: 'POST', body: fd, headers: { Accept: 'text/x-component', Origin: BASE } });
  let id = /\/plan\/(meso_[^/?#"]+)/.exec(r.location)?.[1] ?? '';
  if (!id) {
    const p = await c.req('/plan');
    id = /href="\/plan\/(meso_[^"]+)"/.exec(p.text)?.[1] ?? '';
  }
  return { r, id };
}
async function cleanup() {
  await db.query('DELETE FROM workout_sessions WHERE athlete_id IN (SELECT id FROM users WHERE email LIKE $1)', [TEST_EMAIL_LIKE]);
  await db.query('DELETE FROM workspaces WHERE owner_id IN (SELECT id FROM users WHERE email LIKE $1)', [TEST_EMAIL_LIKE]);
  await db.query('DELETE FROM users WHERE email LIKE $1', [TEST_EMAIL_LIKE]);
  await db.query('DELETE FROM rate_limits');
}

let A, B, C;
console.log(`Security E2E against ${BASE} as ${EMAIL_A}`);
try {
  await cleanup();

  // --- Registration password policy ---
  A = new Client('10.99.0.1');
  let r = await submit(A, '/register', 0, { name: 'Sec A', email: EMAIL_A, password: 'short' });
  ok('register rejects <10 char password', r.text.includes('Password must be at least 10 characters.'), r.text.slice(0, 200));
  r = await submit(A, '/register', 0, { name: 'Sec A', email: EMAIL_A, password: 'password123' });
  ok('register rejects common password', r.text.includes('That password is too common.'), r.text.slice(0, 200));
  r = await submit(A, '/register', 0, { name: 'Sec A', email: EMAIL_A, password: PASS });
  ok('register accepts strong password', r.status === 303 && r.location.includes('/today'), `${r.status} ${r.location}`);
  ok('session cookie set after register', A.cookies.has('mitora_session'));
  const tokenA = A.cookies.get('mitora_session') ?? '';
  const tokenHashA = createHash('sha256').update(tokenA).digest('hex');
  const authA = (await db.query('SELECT id, token_hash FROM sessions_auth WHERE user_id = (SELECT id FROM users WHERE email = $1) ORDER BY created_at DESC LIMIT 1', [EMAIL_A])).rows[0];
  ok('session stores only a SHA-256 token hash', !!authA?.token_hash && authA.token_hash === tokenHashA && authA.id !== tokenA && authA.token_hash !== tokenA, JSON.stringify({ id: authA?.id, hash: authA?.token_hash?.slice(0, 8) }));
  r = await A.req('/');
  ok('signed-in visitor still sees landing', r.status === 200 && r.text.includes('The bar does not move') && r.text.includes('Open app'), `status ${r.status}`);

  const rowA = await db.query('SELECT id FROM users WHERE email = $1', [EMAIL_A]);
  const idA = rowA.rows[0].id;
  const wsA = (await db.query('SELECT id FROM workspaces WHERE owner_id = $1 LIMIT 1', [idA])).rows[0].id;
  const freshA = (await db.query(
    `SELECT
       (SELECT count(*)::int FROM workout_sessions WHERE athlete_id = $1) AS sessions,
       (SELECT count(*)::int FROM set_logs sl JOIN workout_sessions s ON s.id = sl.session_id WHERE s.athlete_id = $1) AS logs,
       (SELECT count(*)::int FROM assignments WHERE athlete_id = $1) AS assignments,
       (SELECT count(*)::int FROM mesocycles WHERE workspace_id = $2) AS plans,
       (SELECT count(*)::int FROM memberships WHERE user_id = $1 AND workspace_id = $2 AND role = 'coach') AS coach_memberships`,
    [idA, wsA],
  )).rows[0];
  ok('new account starts with zero sessions', freshA?.sessions === 0, JSON.stringify(freshA));
  ok('new account starts with zero set logs', freshA?.logs === 0, JSON.stringify(freshA));
  ok('new account starts with no plan assignment', freshA?.assignments === 0, JSON.stringify(freshA));
  ok('new account starts with no plan blocks', freshA?.plans === 0, JSON.stringify(freshA));
  ok('new account owns a personal coach workspace', freshA?.coach_memberships === 1, JSON.stringify(freshA));
  r = await A.req('/today');
  ok('fresh account today shows log-first start workout', r.status === 200 && plainText(r.text).includes('Start workout') && plainText(r.text).includes('What are we lifting today?') && !plainText(r.text).includes('Optional plan'), `status ${r.status}`);
  ok('fresh account today promotes plans as optional', plainText(r.text).includes('Want structure?') && plainText(r.text).includes('Build a plan'));
  r = await A.req('/progress');
  ok('fresh account progress has no sample history', r.status === 200 && plainText(r.text).includes('0 workouts on file') && plainText(r.text).includes('No completed sets yet.'), `status ${r.status}`);
  r = await A.req('/settings');
  ok('fresh account settings shows own profile', r.status === 200 && plainText(r.text).includes(EMAIL_A) && plainText(r.text).includes('0 sessions'), `status ${r.status}`);

  r = await A.req('/plan');
  ok('new account plan library starts empty', r.status === 200 && !/href="\/plan\/meso_/.test(r.text) && plainText(r.text).includes('Build the first block'), `status ${r.status}`);

  // --- Log-first freeform workout ---
  const builtinRows = (await db.query('SELECT id, name FROM exercises WHERE is_builtin ORDER BY name')).rows;
  const bench = builtinRows.find((x) => x.name === 'Barbell Bench Press');
  const otherExercise = builtinRows.find((x) => x.id !== bench?.id);
  ok('built-in exercise library is seeded', !!bench?.id && !!otherExercise?.id, `count=${builtinRows.length}`);
  r = await submit(A, '/today', 'Start workout', {});
  const freeSessionId = /\/workout\/([^/?#"]+)/.exec(r.location)?.[1] ?? '';
  ok('start workout creates a freeform session', r.status === 303 && !!freeSessionId, `${r.status} ${r.location} ${r.text.slice(0, 120)}`);
  const freeRow = (await db.query('SELECT status, day_id, athlete_id FROM workout_sessions WHERE id = $1', [freeSessionId])).rows[0];
  ok('freeform session is live with no plan day', freeRow?.status === 'in_progress' && freeRow.day_id === null && freeRow.athlete_id === idA, JSON.stringify(freeRow));
  r = await A.req(`/workout/${freeSessionId}`);
  ok('freeform workout shows full exercise picker', r.status === 200 && plainText(r.text).includes('Pick exercises') && plainText(r.text).includes('Full library') && r.text.includes('Search the full exercise library'), `status ${r.status}`);
  const addPick = `name="exerciseId" value="${bench.id}"`;
  const addForm = await pageForm(A, `/workout/${freeSessionId}`, addPick);
  ok('picker renders add form for a chosen exercise', addForm.idx >= 0 && addForm.fields.some(([k, v]) => k === 'sessionId' && v === freeSessionId) && addForm.fields.some(([k, v]) => k === 'exerciseId' && v === bench.id), `${addForm.idx} ${JSON.stringify(addForm.fields)}`);
  r = await submit(A, `/workout/${freeSessionId}`, addPick, {});
  const seRow = (await db.query('SELECT id, exercise_id FROM session_exercises WHERE session_id = $1 AND exercise_id = $2', [freeSessionId, bench.id])).rows[0];
  ok('picker adds exercise to freeform session', !!seRow, `${r.status} ${JSON.stringify(seRow)}`);
  r = await submit(A, `/workout/${freeSessionId}`, addPick, {});
  const seCount = (await db.query('SELECT count(*)::int AS n FROM session_exercises WHERE session_id = $1', [freeSessionId])).rows[0].n;
  ok('adding same exercise twice is idempotent', seCount === 1, `count=${seCount}`);

  const jsonHeaders = { 'content-type': 'application/json', Origin: BASE };
  const freeBody = { sessionId: freeSessionId, sessionExerciseId: seRow?.id, exerciseId: bench.id, setIndex: 0, weightKg: 50, reps: 10, rir: 2 };
  r = await A.req('/api/log-set', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ ...freeBody, exerciseId: otherExercise.id }) });
  ok('freeform log-set rejects mismatched exercise', r.status === 400 && r.text.includes('exercise mismatch'), `${r.status} ${r.text}`);
  r = await A.req('/api/log-set', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(freeBody) });
  const firstLog = JSON.parse(r.text);
  ok('freeform log-set logs a valid set', r.status === 200 && !!firstLog.logId, `${r.status} ${r.text.slice(0, 150)}`);
  r = await A.req('/api/log-set', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ ...freeBody, weightKg: 55, reps: 8 }) });
  const secondLog = JSON.parse(r.text);
  const freeLogCount = (await db.query('SELECT count(*)::int AS n FROM set_logs WHERE session_id = $1', [freeSessionId])).rows[0].n;
  ok('freeform set overwrite keeps one row and same log id', r.status === 200 && secondLog.logId === firstLog.logId && freeLogCount === 1, `${r.status} ${secondLog.logId} ${firstLog.logId} count=${freeLogCount}`);

  r = await A.req(`/workout/${freeSessionId}`);
  const freeFinishForm = await pageForm(A, `/workout/${freeSessionId}`, 'Finish workout');
  ok('freeform workout shows finish form after a logged set', freeFinishForm.idx >= 0 && freeFinishForm.fields.some(([k]) => k === 'sessionId'), `${freeFinishForm.idx} ${JSON.stringify(freeFinishForm.fields)}`);
  const fdFinish = new FormData();
  for (const [k, v] of freeFinishForm.fields) fdFinish.append(k, v);
  fdFinish.append('note', 'Freeform session note');
  r = await A.req(`/workout/${freeSessionId}`, { method: 'POST', body: fdFinish, headers: { Accept: 'text/x-component', Origin: BASE } });
  ok('freeform workout finishes with logged set', r.status === 303 && r.location.includes('/today?done=1'), `${r.status} ${r.location} ${r.text.slice(0, 100)}`);
  const freeDone = (await db.query('SELECT status, note, finished_at FROM workout_sessions WHERE id = $1', [freeSessionId])).rows[0];
  ok('freeform session filed as done with note', freeDone?.status === 'done' && freeDone.note === 'Freeform session note' && !!freeDone.finished_at, JSON.stringify(freeDone));

  const repeatFreeForm = await pageForm(A, `/workout/${freeSessionId}`, 'Repeat workout');
  ok('filed freeform workout offers repeat workout', repeatFreeForm.idx >= 0 && repeatFreeForm.fields.some(([k, v]) => k === 'sessionId' && v === freeSessionId), `${repeatFreeForm.idx} ${JSON.stringify(repeatFreeForm.fields)}`);
  r = await submit(A, `/workout/${freeSessionId}`, 'Repeat workout', {});
  const repeatFreeId = /\/workout\/([^/?#"]+)/.exec(r.location)?.[1] ?? '';
  const repeatFreeRow = (await db.query('SELECT status, day_id, athlete_id FROM workout_sessions WHERE id = $1', [repeatFreeId])).rows[0];
  const repeatFreeExercises = (await db.query('SELECT exercise_id FROM session_exercises WHERE session_id = $1', [repeatFreeId])).rows;
  ok('repeat workout starts a quick workout with copied exercises', r.status === 303 && !!repeatFreeId && repeatFreeId !== freeSessionId && repeatFreeRow?.status === 'in_progress' && repeatFreeRow.day_id === null && repeatFreeRow.athlete_id === idA && repeatFreeExercises.length === 1 && repeatFreeExercises[0].exercise_id === bench.id, `${r.status} ${r.location} ${JSON.stringify(repeatFreeRow)} ${JSON.stringify(repeatFreeExercises)}`);
  r = await submit(A, `/workout/${repeatFreeId}`, 'Discard workout', {});
  const repeatFreeGone = (await db.query('SELECT count(*)::int AS n FROM workout_sessions WHERE id = $1', [repeatFreeId])).rows[0].n;
  ok('repeated quick workout can be discarded', repeatFreeGone === 0, `${r.status} ${r.location} count=${repeatFreeGone}`);

  r = await A.req('/progress');
  ok('progress includes freeform workout history', r.status === 200 && plainText(r.text).includes('1 workout on file') && plainText(r.text).includes('Barbell Bench Press') && plainText(r.text).includes('Quick workout'), `status ${r.status}`);
  r = await A.req(`/progress?exercise=${bench.id}`);
  ok('progress charts any logged exercise', r.status === 200 && r.text.includes(`aria-label="${bench.name} estimated one rep max trend"`) && r.text.includes('<svg class="chart-wrap"'), `status ${r.status}`);
  await db.query('UPDATE workout_sessions SET note = $1 WHERE id = $2', ['  =SUM(1,1)', freeSessionId]);
  r = await A.req('/api/export');
  ok('export includes freeform workout rows', r.status === 200 && r.text.includes(',Workout,Barbell Bench Press,1,55,8,2,true,'), r.text.split('\r\n').slice(0, 3).join(' | ').slice(0, 260));
  ok('export neutralises formulas hidden behind leading whitespace', r.text.includes(`"'  =SUM(1,1)"`) && !r.text.includes('\r\n  =SUM(1,1)'), r.text.split('\r\n').find((l) => l.includes('SUM(1,1)'))?.slice(0, 140));

  // --- Resume, empty finish guard, discard ---
  r = await submit(A, '/today', 'Start workout', {});
  const emptySessionId = /\/workout\/([^/?#"]+)/.exec(r.location)?.[1] ?? '';
  ok('second freeform workout starts', r.status === 303 && !!emptySessionId && emptySessionId !== freeSessionId, `${r.status} ${r.location}`);
  r = await A.req('/today');
  ok('today resumes live workout instead of starting another', r.status === 200 && plainText(r.text).includes('Resume workout') && r.text.includes(`/workout/${emptySessionId}`) && !plainText(r.text).includes('Start workout'), `status ${r.status}`);
  r = await A.req(`/workout/${emptySessionId}`);
  ok('empty freeform workout hides finish and offers discard', r.status === 200 && plainText(r.text).includes('Log at least one set to finish.') && plainText(r.text).includes('Discard workout'), `status ${r.status}`);
  const fdEmptyFinish = new FormData();
  for (const [k, v] of freeFinishForm.fields) {
    if (k === 'sessionId') continue;
    fdEmptyFinish.append(k, v);
  }
  fdEmptyFinish.append('sessionId', emptySessionId);
  fdEmptyFinish.append('note', '');
  r = await A.req(`/workout/${emptySessionId}`, { method: 'POST', body: fdEmptyFinish, headers: { Accept: 'text/x-component', Origin: BASE } });
  const emptyRow = (await db.query('SELECT status FROM workout_sessions WHERE id = $1', [emptySessionId])).rows[0];
  ok('empty freeform workout cannot finish', emptyRow?.status === 'in_progress', `${r.status} ${JSON.stringify(emptyRow)}`);
  const discardPick = 'Discard workout';
  const discardForm = await pageForm(A, `/workout/${emptySessionId}`, discardPick);
  ok('discard form carries session id', discardForm.fields.some(([k, v]) => k === 'sessionId' && v === emptySessionId), JSON.stringify(discardForm.fields));
  r = await submit(A, `/workout/${emptySessionId}`, discardPick, {});
  const emptyGone = (await db.query('SELECT count(*)::int AS n FROM workout_sessions WHERE id = $1', [emptySessionId])).rows[0].n;
  ok('discard deletes empty freeform workout', emptyGone === 0, `${r.status} ${r.location} count=${emptyGone}`);

  // --- Concurrent starts keep one live session per athlete ---
  const [startRace1, startRace2] = await Promise.all([
    submit(A, '/today', 'Start workout', {}),
    submit(A, '/today', 'Start workout', {}),
  ]);
  const liveRows = (await db.query("SELECT id, started_at FROM workout_sessions WHERE athlete_id = $1 AND status = 'in_progress'", [idA])).rows;
  ok('concurrent start workout leaves exactly one live session', liveRows.length === 1 && startRace1.status === 303 && startRace2.status === 303, `${JSON.stringify(liveRows)} ${startRace1.status}/${startRace2.status}`);
  const raceSessionId = liveRows[0]?.id;
  if (raceSessionId) {
    r = await submit(A, `/workout/${raceSessionId}`, 'Discard workout', {});
    const liveAfterDiscard = (await db.query("SELECT count(*)::int AS n FROM workout_sessions WHERE athlete_id = $1 AND status = 'in_progress'", [idA])).rows[0].n;
    ok('race session can still be discarded', liveAfterDiscard === 0, `${r.status} ${r.location} live=${liveAfterDiscard}`);
  }

  // --- Coach builds a plan block through the builder ---
  const builtA = await buildBlock(A, wsA, 'Sec Plan', bench.id);
  const blockId = builtA.id;
  ok('coach can build a plan block through the builder', !!blockId, `${builtA.r.status} ${builtA.r.location} ${builtA.r.text.slice(0, 160)}`);
  r = await A.req(`/plan/${blockId}`);
  ok('coach plan page shows AssignForm', r.status === 200 && r.text.includes('Assign mesocycle') && r.text.includes('name="mesocycleId"'), `status ${r.status}`);
  r = await submit(A, `/plan/${blockId}`, 'name="mesocycleId"', { athleteId: idA, startDate: TODAY });
  ok('coach can self-assign a plan as optional', r.text.includes('"ok":true') || r.text.includes('Assigned.'), `${r.status} ${r.text.slice(0, 160)}`);
  const asgnA = (await db.query(`SELECT a.id FROM assignments a JOIN mesocycles m ON m.id = a.mesocycle_id WHERE m.workspace_id = $1 AND a.athlete_id = $2 AND a.active ORDER BY a.created_at DESC LIMIT 1`, [wsA, idA])).rows[0];
  r = await A.req('/today');
  ok('today keeps freeform start while surfacing optional plan', r.status === 200 && plainText(r.text).includes('Optional plan') && plainText(r.text).includes('Start planned session') && plainText(r.text).includes('Start workout'), `status ${r.status}`);

  const tomorrow = new Date(`${TODAY}T00:00:00Z`);
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  const TOMORROW = tomorrow.toISOString().slice(0, 10);
  await db.query('UPDATE assignments SET start_date = $1 WHERE id = $2', [TOMORROW, asgnA.id]);
  r = await A.req('/today');
  ok('upcoming assignment shows starts date and no start button', r.status === 200 && plainText(r.text).includes('Plan starts') && !formsOf(r.text).some((f) => f.includes(`name="assignmentId" value="${asgnA.id}"`)), plainText(r.text).slice(0, 300));
  await db.query('UPDATE assignments SET start_date = $1 WHERE id = $2', [TODAY, asgnA.id]);

  r = await A.req('/coach');
  const inviteCode = /<div class="invite-code">([^<]+)<\/div>/.exec(r.text)?.[1] ?? '';
  ok('invite code is 12 lowercase alnum chars', /^[a-z0-9]{12}$/.test(inviteCode), inviteCode);
  ok('coach roster shows emails', r.text.includes('<th>Email</th>'));

  // --- Login enumeration + rate limit ---
  const attacker = new Client('10.99.0.2');
  r = await submit(attacker, '/login', 0, { email: 'nobody-sec-e2e@example.test', password: 'whatever-wrong-pass' });
  ok('unknown email generic login error', r.text.includes('Invalid email or password.'), r.text.slice(0, 200));
  let limitedAt = -1;
  for (let i = 1; i <= 9; i++) {
    r = await submit(attacker, '/login', 0, { email: EMAIL_A, password: 'wrong-password-xx' });
    if (r.text.includes('Too many attempts')) { limitedAt = i; break; }
    if (!r.text.includes('Invalid email or password.')) ok('unexpected login error', false, r.text.slice(0, 300));
  }
  ok('login rate limited after 8 tries', limitedAt === 9, `limitedAt=${limitedAt}`);
  const rlRow = await db.query('SELECT count(*)::int AS n FROM rate_limits');
  ok('rate limit persisted in DB', rlRow.rows[0].n > 0, String(rlRow.rows[0].n));

  // --- IDOR: user B cannot view A's block ---
  B = new Client('10.99.0.4');
  r = await submit(B, '/register', 0, { name: 'Sec B', email: EMAIL_B, password: PASS });
  ok('second user registered', r.status === 303, `${r.status}`);
  const legacyToken = `legacy-${RUN}`;
  const legacyHash = createHash('sha256').update(legacyToken).digest('hex');
  await db.query(
    `INSERT INTO sessions_auth (id, user_id, expires_at, token_hash)
     SELECT $1, id, now() + interval '1 day', NULL FROM users WHERE email = $2`,
    [legacyToken, EMAIL_B],
  );
  B.cookies.set('mitora_session', legacyToken);
  r = await B.req('/settings');
  const upgraded = (await db.query('SELECT id, token_hash FROM sessions_auth WHERE token_hash = $1', [legacyHash])).rows[0];
  const legacyLeft = (await db.query('SELECT count(*)::int AS n FROM sessions_auth WHERE id = $1', [legacyToken])).rows[0].n;
  ok('legacy raw session cookie is upgraded to a hashed token', r.status === 200 && r.text.includes(EMAIL_B) && !!upgraded && upgraded.id !== legacyToken && upgraded.token_hash === legacyHash && legacyLeft === 0, `${r.status} ${JSON.stringify(upgraded)} legacyLeft=${legacyLeft}`);
  r = await submit(new Client('10.99.0.3'), '/login', 0, { email: EMAIL_B, password: PASS });
  ok('legitimate login for another account works while A is pair-limited', r.status === 303 && r.location.includes('/today'), `${r.status} ${r.location}`);
  r = await B.req(`/plan/${blockId}`);
  ok('non-member gets 404 for other workspace plan', r.status === 404, `status ${r.status}`);
  r = await B.req(`/workout/${freeSessionId}`);
  ok('non-owner gets 404 for freeform workout', r.status === 404, `status ${r.status}`);
  r = await B.req('/api/log-set', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ ...freeBody, sessionId: freeSessionId, sessionExerciseId: seRow?.id, exerciseId: bench.id }) });
  ok('other user cannot log into freeform workout', r.status === 404 && r.text.includes('not found'), `${r.status} ${r.text}`);
  const rowB = await db.query('SELECT id FROM users WHERE email = $1', [EMAIL_B]);
  const idB = rowB.rows[0].id;
  const freshB = (await db.query(
    `SELECT
       (SELECT count(*)::int FROM workout_sessions WHERE athlete_id = $1) AS sessions,
       (SELECT count(*)::int FROM assignments WHERE athlete_id = $1) AS assignments`,
    [idB],
  )).rows[0];
  ok('every new account starts clean with no plan', freshB?.sessions === 0 && freshB?.assignments === 0, JSON.stringify(freshB));
  r = await B.req('/settings');
  ok('second user settings only shows their own account', r.status === 200 && r.text.includes(EMAIL_B) && !r.text.includes(EMAIL_A), `status ${r.status}`);

  // --- Athlete C joins A's workspace ---
  C = new Client('10.99.0.5');
  r = await submit(C, '/register', 0, { name: 'Sec C', email: EMAIL_C, password: PASS });
  ok('third user registered', r.status === 303, `${r.status}`);
  const rowC = await db.query('SELECT id FROM users WHERE email = $1', [EMAIL_C]);
  const idC = rowC.rows[0].id;
  r = await submit(C, '/coach', 'name="inviteCode"', { inviteCode });
  ok('athlete joins workspace with invite code', r.status === 303 && r.location.includes('/today'), `${r.status} ${r.location}`);
  const mem = await db.query('SELECT role FROM memberships WHERE workspace_id = $1 AND user_id = $2', [wsA, idC]);
  ok('joined member has athlete role', mem.rows[0]?.role === 'athlete', JSON.stringify(mem.rows));
  r = await submit(C, '/coach', 'name="inviteCode"', { inviteCode });
  const memCount = (await db.query('SELECT count(*)::int AS n FROM memberships WHERE workspace_id = $1 AND user_id = $2', [wsA, idC])).rows[0].n;
  ok('reusing an invite code keeps one membership', r.status === 303 && memCount === 1, `${r.status} count=${memCount}`);

  // --- Athlete can view block but cannot assign or build ---
  r = await C.req(`/plan/${blockId}`);
  ok('athlete member can view workspace block', r.status === 200);
  ok('athlete does not get AssignForm', r.text.includes('Only workspace coaches can assign blocks.') && !r.text.includes('name="mesocycleId"'), r.text.slice(0, 200));
  ok('athlete block view hides other member emails', !r.text.includes(EMAIL_A) && !r.text.includes(EMAIL_B), r.text.slice(0, 200));
  r = await C.req('/coach');
  ok('joined user keeps personal workspace access', r.status === 200 && decode(r.text).includes("Sec C's Training") && !r.text.includes(EMAIL_A) && !r.text.includes(EMAIL_B), `status ${r.status}`);
  ok('coach page lists joined team in workspace switcher', r.text.includes(`/coach?workspace=${wsA}`), `href for ${wsA} missing`);
  r = await C.req(`/coach?workspace=${wsA}`);
  ok('workspace query opens joined team roster for athlete', r.status === 200 && plainText(r.text).includes("Sec A's Training") && plainText(r.text).includes('The team.') && !r.text.includes(EMAIL_A) && !r.text.includes(EMAIL_B), `status ${r.status} ${plainText(r.text).slice(0, 240)}`);
  r = await C.req('/plan');
  ok('default plan stays personal after joining a team', r.status === 200 && !r.text.includes(`/plan/${blockId}`) && r.text.includes(`/plan?workspace=${wsA}`), `status ${r.status}`);
  r = await C.req(`/plan?workspace=${wsA}`);
  ok('plan workspace query shows joined team block library', r.status === 200 && r.text.includes(`/plan/${blockId}`) && r.text.includes(`/plan/new?workspace=${wsA}`), `status ${r.status}`);
  r = await C.req('/plan?workspace=ws_not-a-member');
  ok('unknown workspace query falls back to personal plan', r.status === 200 && !r.text.includes(`/plan/${blockId}`), `status ${r.status}`);

  // C builds a block in their own personal workspace, then reuses that coach form to try assigning A's block
  const wsC = (await db.query('SELECT id FROM workspaces WHERE owner_id = $1 LIMIT 1', [idC])).rows[0].id;
  const builtC = await buildBlock(C, wsC, 'C Personal Plan', bench.id);
  const ownBlock = builtC.id;
  ok('joined user keeps personal plan separate', !!ownBlock && ownBlock !== blockId, `${builtC.r.status} ${JSON.stringify(ownBlock)} ${builtC.r.text.slice(0, 120)}`);

  const wsACount = async () => (await db.query('SELECT count(*)::int AS n FROM mesocycles WHERE workspace_id = $1', [wsA])).rows[0].n;
  const dupBefore = await wsACount();
  const dupForm = await pageForm(A, `/plan/${blockId}`, 'Duplicate block');
  ok('coach block page offers duplicate form', dupForm.idx >= 0 && dupForm.fields.some(([k, v]) => k === 'blockId' && v === blockId), `${dupForm.idx} ${JSON.stringify(dupForm.fields)}`);
  r = await submit(A, `/plan/${blockId}`, 'Duplicate block', {});
  const copyId = /\/plan\/(meso_[^/?#"]+)/.exec(r.location)?.[1] ?? '';
  const copyRow = (await db.query('SELECT id, workspace_id, name, weeks FROM mesocycles WHERE id = $1', [copyId])).rows[0];
  const copyDays = (await db.query('SELECT id, name FROM days WHERE mesocycle_id = $1', [copyId])).rows;
  const copyRx = (await db.query('SELECT exercise_id, sets, rep_min, rep_max, rir_by_week, load_kg, step_kg, rest_sec FROM prescriptions p JOIN days d ON d.id = p.day_id WHERE d.mesocycle_id = $1', [copyId])).rows[0];
  const srcRx = (await db.query('SELECT exercise_id, sets, rep_min, rep_max, rir_by_week, load_kg, step_kg, rest_sec FROM prescriptions p JOIN days d ON d.id = p.day_id WHERE d.mesocycle_id = $1', [blockId])).rows[0];
  ok('coach duplicates block into the same workspace', r.status === 303 && !!copyId && copyId !== blockId && copyRow?.workspace_id === wsA && copyRow?.name === 'Sec Plan (copy)' && Number(copyRow?.weeks) === 3, `${r.status} ${r.location} ${JSON.stringify(copyRow)}`);
  ok('duplicate copies days and prescriptions', copyDays.length === 1 && copyDays[0]?.name === 'Push' && !!copyRx && copyRx.exercise_id === bench.id && Number(copyRx.sets) === 3 && Number(copyRx.load_kg) === 40 && Number(copyRx.step_kg) === 2.5 && Number(copyRx.rest_sec) === 150 && JSON.stringify(copyRx.rir_by_week) === JSON.stringify(srcRx?.rir_by_week), `${JSON.stringify(copyDays)} ${JSON.stringify(copyRx)}`);
  // --- Block editing, renaming, and usage locking ---
  r = await A.req(`/plan/${blockId}`);
  ok('coach block page links to block editing', r.status === 200 && r.text.includes(`/plan/${blockId}/edit`) && plainText(r.text).includes('Edit block'), `status ${r.status}`);

  const editForm = await pageForm(A, `/plan/${copyId}/edit`, 'Save changes');
  ok('coach can open edit builder for an unused block', editForm.page.status === 200 && editForm.idx >= 0 && editForm.fields.some(([k, v]) => k === 'mesocycleId' && v === copyId) && editForm.fields.some(([k, v]) => k === 'dayName' && v === 'Push'), `status ${editForm.page.status} idx=${editForm.idx} ${JSON.stringify(editForm.fields)}`);

  r = await submit(A, `/plan/${copyId}/edit`, 'Save changes', {
    name: 'Sec Plan Edited',
    weeks: '3',
    dayName: 'Push Edited',
    dayPayload: JSON.stringify([{ exerciseId: 'ex_wrong', sets: 4, repMin: 8, repMax: 12, loadKg: 50, stepKg: 5, restSec: 90 }]),
  });
  const afterBadEdit = (await db.query('SELECT name FROM mesocycles WHERE id = $1', [copyId])).rows[0];
  ok('block update rejects an unavailable exercise', r.text.includes('not available in this workspace') && afterBadEdit?.name === 'Sec Plan (copy)', `${r.status} ${r.text.slice(0, 300)} ${JSON.stringify(afterBadEdit)}`);

  const editedPayload = JSON.stringify([
    { exerciseId: bench.id, sets: 4, repMin: 8, repMax: 12, loadKg: 50, stepKg: 5, restSec: 90 },
  ]);
  r = await submit(A, `/plan/${copyId}/edit`, 'Save changes', {
    name: 'Sec Plan Edited',
    weeks: '3',
    dayName: 'Push Edited',
    dayPayload: editedPayload,
  });
  const editedMeso = (await db.query('SELECT name, weeks, goal FROM mesocycles WHERE id = $1', [copyId])).rows[0];
  const editedDays = (await db.query('SELECT id, name FROM days WHERE mesocycle_id = $1 ORDER BY order_index', [copyId])).rows;
  const editedRxs = (await db.query('SELECT p.exercise_id, p.sets, p.rep_min, p.rep_max, p.rir_by_week, p.load_kg, p.step_kg, p.rest_sec FROM prescriptions p JOIN days d ON d.id = p.day_id WHERE d.mesocycle_id = $1', [copyId])).rows;
  ok('coach updates an unused block in place', r.status === 303 && r.location.includes(`/plan/${copyId}`), `${r.status} ${r.location} ${r.text.slice(0, 160)}`);
  ok('block update replaces days and prescriptions safely', editedMeso?.name === 'Sec Plan Edited' && Number(editedMeso?.weeks) === 3 && editedMeso?.goal === 'hypertrophy' && editedDays.length === 1 && editedDays[0]?.name === 'Push Edited' && editedRxs.length === 1 && editedRxs[0]?.exercise_id === bench.id && Number(editedRxs[0]?.sets) === 4 && Number(editedRxs[0]?.load_kg) === 50 && Number(editedRxs[0]?.step_kg) === 5 && Number(editedRxs[0]?.rest_sec) === 90 && JSON.stringify(editedRxs[0]?.rir_by_week) === JSON.stringify([3, 1]), `${JSON.stringify(editedMeso)} ${JSON.stringify(editedDays)} ${JSON.stringify(editedRxs)}`);

  const forgedEditFd = new FormData();
  for (const [k, v] of editForm.fields) forgedEditFd.append(k, v);
  forgedEditFd.set('name', 'Hijacked Edit');
  forgedEditFd.set('weeks', '3');
  forgedEditFd.set('dayName', 'Hijack');
  forgedEditFd.set('dayPayload', editedPayload);
  r = await C.req(`/plan/${ownBlock}/edit`, { method: 'POST', body: forgedEditFd, headers: { Accept: 'text/x-component', Origin: BASE } });
  const afterForgedEdit = (await db.query('SELECT name FROM mesocycles WHERE id = $1', [copyId])).rows[0];
  ok('athlete forged block update is rejected', r.text.includes('only workspace coaches can edit it') && afterForgedEdit?.name === 'Sec Plan Edited', `${r.status} ${r.text.slice(0, 300)} ${JSON.stringify(afterForgedEdit)}`);

  const lockedForm = await pageForm(A, `/plan/${blockId}/edit`, 'Rename block');
  ok('assigned block edit page is locked to rename only', lockedForm.page.status === 200 && plainText(lockedForm.page.text).includes('Program locked') && lockedForm.idx >= 0 && lockedForm.fields.some(([k, v]) => k === 'blockId' && v === blockId) && !lockedForm.page.text.includes('Save changes'), `status ${lockedForm.page.status} ${JSON.stringify(lockedForm.fields)}`);
  r = await C.req(`/plan/${copyId}/edit`);
  ok('athlete member gets 404 for block editing', r.status === 404, `status ${r.status}`);
  r = await B.req(`/plan/${copyId}/edit`);
  ok('non-member gets 404 for block editing', r.status === 404, `status ${r.status}`);

  const origBeforeForgeRename = (await db.query('SELECT name FROM mesocycles WHERE id = $1', [blockId])).rows[0]?.name;
  const renameFd = new FormData();
  for (const [k, v] of lockedForm.fields) renameFd.append(k, v);
  renameFd.set('name', 'Hijacked Plan');
  r = await C.req(`/plan/${ownBlock}/edit`, { method: 'POST', body: renameFd, headers: { Accept: 'text/x-component', Origin: BASE } });
  const origAfterForgeRename = (await db.query('SELECT name FROM mesocycles WHERE id = $1', [blockId])).rows[0]?.name;
  ok('athlete forged block rename is rejected', r.text.includes('only workspace coaches can rename it') && origBeforeForgeRename === 'Sec Plan' && origAfterForgeRename === 'Sec Plan', `${r.status} ${r.text.slice(0, 300)} ${origBeforeForgeRename} -> ${origAfterForgeRename}`);

  r = await submit(A, `/plan/${blockId}/edit`, 'Rename block', { name: 'Sec Plan v2' });
  const renamedMeso = (await db.query('SELECT name, weeks FROM mesocycles WHERE id = $1', [blockId])).rows[0];
  const renamedDays = (await db.query('SELECT id, name FROM days WHERE mesocycle_id = $1', [blockId])).rows;
  const renamedRx = (await db.query('SELECT p.exercise_id, p.sets, p.load_kg, p.rest_sec FROM prescriptions p JOIN days d ON d.id = p.day_id WHERE d.mesocycle_id = $1', [blockId])).rows[0];
  ok('coach renames an assigned block without touching its program', r.status === 200 && renamedMeso?.name === 'Sec Plan v2' && renamedDays.length === 1 && renamedDays[0]?.name === 'Push' && renamedRx?.exercise_id === bench.id && Number(renamedRx?.sets) === 3 && Number(renamedRx?.load_kg) === 40 && Number(renamedRx?.rest_sec) === 150, `${r.status} ${JSON.stringify(renamedMeso)} ${JSON.stringify(renamedDays)} ${JSON.stringify(renamedRx)} ${r.text.slice(0, 200)}`);

  const dupFd = new FormData();
  for (const [k, v] of dupForm.fields) dupFd.append(k, v);
  r = await C.req(`/plan/${ownBlock}`, { method: 'POST', body: dupFd, headers: { Accept: 'text/x-component', Origin: BASE } });
  const dupAfter = await wsACount();
  ok('athlete forged duplicate is rejected', dupAfter === dupBefore + 1, `${r.status} ${r.location} before=${dupBefore} after=${dupAfter}`);
  const ownPlanForm = await pageForm(C, `/plan/${ownBlock}`, 'name="mesocycleId"');
  ok('C has their own coach assign form for action reuse test', ownPlanForm.idx >= 0 && ownPlanForm.fields.length > 0);
  const fdAssign = new FormData();
  for (const [k, v] of ownPlanForm.fields) {
    if (k === 'mesocycleId') continue;
    fdAssign.append(k, v);
  }
  fdAssign.append('mesocycleId', blockId);
  fdAssign.append('athleteId', idC);
  fdAssign.append('startDate', TODAY);
  r = await C.req(`/plan/${ownBlock}`, { method: 'POST', body: fdAssign, headers: { Accept: 'text/x-component', Origin: BASE } });
  ok('athlete forged assign rejected', r.text.includes('Only workspace coaches can assign blocks.'), r.text.slice(0, 300));
  const noAsgn = await db.query('SELECT count(*)::int AS n FROM assignments a JOIN mesocycles m ON m.id = a.mesocycle_id WHERE m.workspace_id = $1 AND a.athlete_id = $2', [wsA, idC]);
  ok('forged assignment created no row', noAsgn.rows[0].n === 0, JSON.stringify(noAsgn.rows));

  // C tries building a block in A's workspace using their own /plan/new action ID
  const newForm = await pageForm(C, '/plan/new', 'name="workspaceId"');
  ok('C /plan/new has builder form', newForm.idx >= 0 && newForm.fields.length > 0, `${newForm.idx} ${newForm.fields.length}`);
  const fdBuild = new FormData();
  for (const [k, v] of newForm.fields) {
    if (k === 'workspaceId' || k === 'name') continue;
    fdBuild.append(k, v);
  }
  fdBuild.append('workspaceId', wsA);
  fdBuild.append('name', 'Athlete evil block');
  r = await C.req('/plan/new', { method: 'POST', body: fdBuild, headers: { Accept: 'text/x-component', Origin: BASE } });
  ok('athlete forged build in other workspace rejected', r.text.includes('Only workspace coaches can build blocks.'), r.text.slice(0, 300));

  // --- Coach assigns block to C ---
  r = await submit(A, `/plan/${blockId}`, 'name="mesocycleId"', { athleteId: idC, startDate: TODAY });
  ok('coach assigns block to athlete', r.text.includes('"ok":true') || r.text.includes('Assigned.'), `${r.status} ${r.text.slice(0, 150)}`);
  const asgn = (await db.query(`SELECT a.id, a.mesocycle_id FROM assignments a JOIN mesocycles m ON m.id=a.mesocycle_id WHERE m.workspace_id=$1 AND a.athlete_id=$2 AND a.active ORDER BY a.created_at DESC LIMIT 1`, [wsA, idC])).rows[0];
  ok('active assignment exists', !!asgn);

  // C starts session from today page
  r = await C.req('/today');
  const todayForms = formsOf(r.text);
  const startIdx = todayForms.findIndex((f) => f.includes(`name="assignmentId" value="${asgn.id}"`));
  ok('athlete today page offers start session for assignment', startIdx >= 0, `startIdx=${startIdx}`);
  r = await submit(C, '/today', startIdx, {});
  const sessionId = /\/workout\/([^/?#"]+)/.exec(r.location)?.[1] ?? '';
  ok('start session redirects to workout', r.status === 303 && !!sessionId, `${r.status} ${r.location}`);
  const rx = (await db.query(`SELECT p.id, p.exercise_id, p.sets, p.day_id FROM prescriptions p JOIN workout_sessions s ON s.day_id = p.day_id WHERE s.id = $1 ORDER BY p.order_index LIMIT 1`, [sessionId])).rows[0];
  ok('session day has prescription', !!rx, JSON.stringify(rx));

  // --- log-set API hardening ---
  const sess = (await db.query('SELECT status, athlete_id, day_id FROM workout_sessions WHERE id = $1', [sessionId])).rows[0];
  ok('session is in_progress and owned by C', sess?.status === 'in_progress' && sess.athlete_id === idC);
  const goodBody = { sessionId, prescriptionId: rx.id, exerciseId: rx.exercise_id, setIndex: 0, weightKg: 60, reps: 8, rir: 2 };
  r = await C.req('/api/log-set', { method: 'POST', headers: { ...jsonHeaders, Origin: 'https://evil.example' }, body: JSON.stringify(goodBody) });
  ok('log-set rejects cross-origin', r.status === 403, `${r.status} ${r.text.slice(0, 100)}`);
  r = await C.req('/api/log-set', { method: 'POST', headers: { ...jsonHeaders, Origin: 'null' }, body: JSON.stringify(goodBody) });
  ok('log-set rejects null origin', r.status === 403, `${r.status}`);
  r = await C.req('/api/log-set', { method: 'POST', headers: { ...jsonHeaders, 'sec-fetch-site': 'cross-site' }, body: JSON.stringify(goodBody) });
  ok('log-set rejects cross-site fetch metadata', r.status === 403, `${r.status}`);
  r = await C.req('/api/log-set', { method: 'POST', headers: { 'content-type': 'text/plain', Origin: BASE }, body: JSON.stringify(goodBody) });
  ok('log-set requires JSON content type', r.status === 415, `${r.status}`);
  r = await C.req('/api/log-set', { method: 'POST', headers: { ...jsonHeaders, Origin: BASE.replace('http:', 'https:') }, body: JSON.stringify(goodBody) });
  ok('log-set rejects mismatched origin protocol', r.status === 403, `${r.status} ${r.text.slice(0, 100)}`);
  r = await C.req('/api/log-set', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ ...goodBody, setIndex: rx.sets }) });
  ok('log-set rejects setIndex >= prescribed sets', r.status === 400 && r.text.includes('out of range'), `${r.status} ${r.text}`);
  r = await C.req('/api/log-set', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ ...goodBody, rir: 6 }) });
  ok('log-set rejects RIR above 5', r.status === 400 && r.text.includes('invalid set values'), `${r.status} ${r.text}`);
  r = await C.req('/api/log-set', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ ...goodBody, rir: 1.5 }) });
  ok('log-set rejects fractional RIR', r.status === 400 && r.text.includes('invalid set values'), `${r.status} ${r.text}`);
  r = await C.req('/api/log-set', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ ...goodBody, pad: 'x'.repeat(5000) }) });
  ok('log-set rejects oversized JSON bodies', r.status === 413 && r.text.includes('body too large'), `${r.status} ${r.text.slice(0, 100)}`);
  r = await C.req('/api/log-set', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ ...goodBody, exerciseId: 'ex_wrong' }) });
  ok('log-set rejects mismatched exercise/prescription', r.status === 400 && r.text.includes('prescription mismatch'), `${r.status} ${r.text}`);
  r = await C.req('/api/log-set', { method: 'POST', headers: jsonHeaders, body: JSON.stringify(goodBody) });
  const logId = JSON.parse(r.text).logId;
  ok('log-set logs a valid set', r.status === 200 && !!logId, `${r.status} ${r.text.slice(0, 150)}`);
  r = await A.req('/api/log-set', { method: 'DELETE', headers: jsonHeaders, body: JSON.stringify({ logId }) });
  ok('other user cannot delete someone else\'s set', r.status === 404, `${r.status} ${r.text}`);
  r = await C.req('/api/log-set', { method: 'DELETE', headers: { ...jsonHeaders, Origin: 'https://evil.example' }, body: JSON.stringify({ logId }) });
  ok('log-set DELETE rejects cross-origin', r.status === 403, `${r.status}`);
  r = await C.req('/api/log-set', { method: 'DELETE', headers: { 'content-type': 'text/plain', Origin: BASE }, body: JSON.stringify({ logId }) });
  ok('log-set DELETE requires JSON content type', r.status === 415, `${r.status}`);
  r = await C.req('/api/log-set', { method: 'DELETE', headers: jsonHeaders, body: JSON.stringify({ logId }) });
  ok('owner deletes own set', r.status === 200, `${r.status} ${r.text.slice(0, 100)}`);

  // --- Finish session, note capped, idempotent ---
  r = await C.req(`/workout/${sessionId}`);
  const finishIdx = formsOf(r.text).findIndex((f) => f.includes('Finish session'));
  ok('workout page shows finish form in progress', finishIdx >= 0);
  // log another set so finish has progression input
  r = await C.req('/api/log-set', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ ...goodBody, setIndex: 0, reps: 10, rir: 1 }) });
  ok('re-log set works', r.status === 200);
  const finishForm = await pageForm(C, `/workout/${sessionId}`, 'Finish session');
  ok('finish form captured', finishForm.idx >= 0 && finishForm.fields.length > 0);
  async function submitFinish(note) {
    const fd = new FormData();
    for (const [k, v] of finishForm.fields) fd.append(k, v);
    fd.append('note', note);
    return C.req(`/workout/${sessionId}`, { method: 'POST', body: fd, headers: { Accept: 'text/x-component', Origin: BASE } });
  }
  const longNote = 'first-note-' + 'x'.repeat(2200);
  r = await submitFinish(longNote);
  ok('finish session works', r.status === 303 && r.location.includes('/today?done=1'), `${r.status} ${r.location}`);
  const doneRow = (await db.query('SELECT status, note FROM workout_sessions WHERE id = $1', [sessionId])).rows[0];
  ok('finish marks done and truncates note to <=2000', doneRow.status === 'done' && doneRow.note.length === 2000, `status=${doneRow.status} len=${doneRow.note?.length}`);
  r = await C.req('/api/log-set', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ ...goodBody, setIndex: 1 }) });
  ok('log-set rejects done session', r.status === 400 && r.text.includes('not open'), `${r.status} ${r.text}`);
  r = await submitFinish('second-note');
  const doneRow2 = (await db.query('SELECT status, note FROM workout_sessions WHERE id = $1', [sessionId])).rows[0];
  ok('double finish is a no-op', doneRow2.note.startsWith('first-note-'), `note=${doneRow2.note?.slice(0, 30)}`);

  // --- Progression overrides are isolated per assignment ---
  const loadC = (await db.query('SELECT load_kg FROM prescription_loads WHERE assignment_id = $1 AND prescription_id = $2', [asgn.id, rx.id])).rows[0];
  const baseBeforeA = (await db.query('SELECT load_kg FROM prescriptions WHERE id = $1', [rx.id])).rows[0];
  ok('finish stores a progression override for the athlete assignment', Number(loadC?.load_kg) === 42.5 && Number(baseBeforeA?.load_kg) === 40, `${JSON.stringify(loadC)} base=${JSON.stringify(baseBeforeA)}`);
  r = await C.req(`/workout/${sessionId}`);
  ok('planned workout renders the assignment-specific load', r.status === 200 && plainText(r.text).includes('Load 42.5 kg'), plainText(r.text).slice(0, 500));
  const repeatPlanForm = await pageForm(C, `/workout/${sessionId}`, 'Repeat workout');
  ok('filed planned session offers repeat workout', repeatPlanForm.idx >= 0 && repeatPlanForm.fields.some(([k, v]) => k === 'sessionId' && v === sessionId), `${repeatPlanForm.idx} ${JSON.stringify(repeatPlanForm.fields)}`);
  r = await submit(C, `/workout/${sessionId}`, 'Repeat workout', {});
  const repeatPlanId = /\/workout\/([^/?#"]+)/.exec(r.location)?.[1] ?? '';
  const repeatPlanRow = (await db.query('SELECT status, day_id, athlete_id FROM workout_sessions WHERE id = $1', [repeatPlanId])).rows[0];
  const repeatPlanExercises = (await db.query('SELECT exercise_id FROM session_exercises WHERE session_id = $1', [repeatPlanId])).rows;
  ok('repeating a planned session starts a quick workout with its movements', r.status === 303 && !!repeatPlanId && repeatPlanId !== sessionId && repeatPlanRow?.status === 'in_progress' && repeatPlanRow.day_id === null && repeatPlanRow.athlete_id === idC && repeatPlanExercises.length === 1 && repeatPlanExercises[0].exercise_id === rx.exercise_id, `${r.status} ${r.location} ${JSON.stringify(repeatPlanRow)} ${JSON.stringify(repeatPlanExercises)}`);
  r = await submit(C, `/workout/${repeatPlanId}`, 'Discard workout', {});
  const repeatPlanGone = (await db.query('SELECT count(*)::int AS n FROM workout_sessions WHERE id = $1', [repeatPlanId])).rows[0].n;
  ok('repeated planned quick workout can be discarded', repeatPlanGone === 0, `${r.status} ${r.location} count=${repeatPlanGone}`);

  r = await A.req(`/coach/${idC}?workspace=${wsA}`);
  ok('coach views athlete detail with workspace-scoped block and adherence', r.status === 200 && r.text.includes(EMAIL_C) && plainText(r.text).includes('Sec C') && plainText(r.text).includes('Sec Plan') && plainText(r.text).includes('Week 1 of 3') && plainText(r.text).includes('Recent sessions') && plainText(r.text).includes('Done'), `status ${r.status} ${plainText(r.text).slice(0, 400)}`);
  ok('coach athlete detail hides session notes', !r.text.includes('first-note-'), 'session note leaked');
  r = await A.req(`/coach?workspace=${wsA}`);
  ok('coach roster links to athlete detail', r.status === 200 && r.text.includes(`/coach/${idC}?workspace=${wsA}`), `status ${r.status}`);
  r = await B.req(`/coach/${idC}`);
  ok('non-member cannot view coach athlete detail', r.status === 404, `status ${r.status}`);
  r = await A.req(`/coach/${idB}`);
  ok('coach cannot view athlete outside their workspace', r.status === 404, `status ${r.status}`);
  r = await C.req(`/coach/${idA}`);
  ok('athlete cannot use the coach athlete detail route', r.status === 404, `status ${r.status}`);
  r = await A.req(`/coach/${idC}?workspace=ws_not-shared`);
  ok('coach athlete detail rejects unrelated workspace query', r.status === 404, `status ${r.status}`);
  r = await C.req('/today');
  ok('today marks a completed week and hides another planned start', r.status === 200 && plainText(r.text).includes('Week 1 complete') && !formsOf(r.text).some((f) => f.includes(`name="assignmentId" value="${asgn.id}"`)), plainText(r.text).slice(0, 300));

  const countASessions = async () => (await db.query('SELECT count(*)::int AS n FROM workout_sessions WHERE assignment_id = $1', [asgnA.id])).rows[0].n;
  r = await submit(A, '/today', 'Start planned session', { week: '2' });
  ok('forged session week inside the block is rejected', (await countASessions()) === 0, `${r.status} ${r.location}`);
  r = await submit(A, '/today', 'Start planned session', { date: TOMORROW });
  ok('forged future session date is rejected', (await countASessions()) === 0, `${r.status} ${r.location}`);
  r = await submit(A, '/today', 'Start planned session', { week: '4' });
  ok('forged session week beyond the block is rejected', (await countASessions()) === 0, `${r.status} ${r.location}`);

  r = await submit(A, '/today', 'Start planned session', {});
  const sessionA = /\/workout\/([^/?#"]+)/.exec(r.location)?.[1] ?? '';
  ok('valid planned session starts for the other athlete', r.status === 303 && !!sessionA && (await countASessions()) === 1, `${r.status} ${r.location}`);
  r = await A.req(`/workout/${sessionA}`);
  ok('other athlete still sees the shared base load, not the first athlete override', r.status === 200 && plainText(r.text).includes('Load 40 kg') && !plainText(r.text).includes('Load 42.5 kg'), plainText(r.text).slice(0, 500));
  r = await A.req('/api/log-set', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ sessionId: sessionA, prescriptionId: rx.id, exerciseId: rx.exercise_id, setIndex: 0, weightKg: 40, reps: 10, rir: 1 }) });
  ok('other athlete logs against the base load', r.status === 200, `${r.status} ${r.text.slice(0, 100)}`);
  r = await submit(A, `/workout/${sessionA}`, 'Finish session', { note: '' });
  const overrides = (await db.query('SELECT assignment_id, load_kg FROM prescription_loads WHERE prescription_id = $1 ORDER BY assignment_id', [rx.id])).rows;
  const baseAfterA = (await db.query('SELECT load_kg FROM prescriptions WHERE id = $1', [rx.id])).rows[0];
  ok('each assignment keeps its own progression load', r.status === 303 && overrides.length === 2 && overrides.every((x) => Number(x.load_kg) === 42.5) && Number(baseAfterA?.load_kg) === 40, `${r.status} ${JSON.stringify(overrides)} base=${JSON.stringify(baseAfterA)}`);

  // --- Coach assigns a block from athlete detail ---
  const athleteAssign = await pageForm(A, `/coach/${idC}?workspace=${wsA}`, 'Assign block');
  ok('coach athlete detail offers assign block form', athleteAssign.page.status === 200 && athleteAssign.idx >= 0 && athleteAssign.fields.some(([k, v]) => k === 'athleteId' && v === idC) && athleteAssign.page.text.includes(`value="${copyId}"`) && plainText(athleteAssign.page.text).includes('(current)'), `status ${athleteAssign.page.status} idx=${athleteAssign.idx} ${JSON.stringify(athleteAssign.fields)}`);

  r = await submit(A, `/coach/${idC}?workspace=${wsA}`, 'Assign block', { mesocycleId: copyId, startDate: TODAY });
  const cAssignments = (await db.query(
    `SELECT a.id, a.mesocycle_id, a.active
     FROM assignments a JOIN mesocycles m ON m.id = a.mesocycle_id
     WHERE m.workspace_id = $1 AND a.athlete_id = $2
     ORDER BY a.created_at DESC, a.id DESC`,
    [wsA, idC],
  )).rows;
  const activeC = cAssignments.find((a) => a.active);
  const retiredOldAsgn = cAssignments.find((a) => a.id === asgn.id);
  ok('coach assigns a block from athlete detail', r.text.includes('"ok":true') || r.text.includes('Assigned.'), `${r.status} ${r.text.slice(0, 200)}`);
  ok('new assignment retires the previous active block', cAssignments.filter((a) => a.active).length === 1 && activeC?.mesocycle_id === copyId && activeC?.id !== asgn.id && retiredOldAsgn?.active === false, JSON.stringify(cAssignments));

  r = await A.req(`/coach/${idC}?workspace=${wsA}`);
  ok('coach detail reflects the newly assigned block', r.status === 200 && plainText(r.text).includes('Sec Plan Edited') && plainText(r.text).includes('Week 1 of 3') && plainText(r.text).includes('(current)'), `status ${r.status} ${plainText(r.text).slice(0, 500)}`);

  const lockedCopy = await pageForm(A, `/plan/${copyId}/edit`, 'Rename block');
  ok('newly assigned copy becomes edit-locked', lockedCopy.page.status === 200 && plainText(lockedCopy.page.text).includes('Program locked') && !lockedCopy.page.text.includes('Save changes'), `status ${lockedCopy.page.status}`);

  const staleFd = new FormData();
  for (const [k, v] of editForm.fields) staleFd.append(k, v);
  staleFd.set('name', 'Sec Plan Hijacked');
  staleFd.set('weeks', '3');
  staleFd.set('dayName', 'Hijacked Day');
  staleFd.set('dayPayload', JSON.stringify([{ exerciseId: bench.id, sets: 5, repMin: 5, repMax: 5, loadKg: 99, stepKg: 1, restSec: 300 }]));
  r = await A.req(`/plan/${copyId}/edit`, { method: 'POST', body: staleFd, headers: { Accept: 'text/x-component', Origin: BASE } });
  const staleMeso = (await db.query('SELECT name, weeks FROM mesocycles WHERE id = $1', [copyId])).rows[0];
  const staleDays = (await db.query('SELECT id, name FROM days WHERE mesocycle_id = $1', [copyId])).rows;
  const staleRx = (await db.query('SELECT p.sets, p.load_kg, p.rest_sec FROM prescriptions p JOIN days d ON d.id = p.day_id WHERE d.mesocycle_id = $1', [copyId])).rows[0];
  ok('block update is rejected after the block becomes assigned', r.text.includes('assignments or sessions'), `${r.status} ${r.text.slice(0, 300)}`);
  ok('rejected stale update leaves the assigned block unchanged', staleMeso?.name === 'Sec Plan Edited' && staleDays.length === 1 && staleDays[0]?.name === 'Push Edited' && Number(staleRx?.sets) === 4 && Number(staleRx?.load_kg) === 50 && Number(staleRx?.rest_sec) === 90, `${JSON.stringify(staleMeso)} ${JSON.stringify(staleDays)} ${JSON.stringify(staleRx)}`);

  r = await submit(A, `/plan/${copyId}/edit`, 'Rename block', { name: 'Sec Plan Copy v2' });
  const renamedCopy = (await db.query('SELECT name, weeks FROM mesocycles WHERE id = $1', [copyId])).rows[0];
  const renamedCopyDays = (await db.query('SELECT id, name FROM days WHERE mesocycle_id = $1', [copyId])).rows;
  const renamedCopyRx = (await db.query('SELECT p.sets, p.load_kg, p.rest_sec FROM prescriptions p JOIN days d ON d.id = p.day_id WHERE d.mesocycle_id = $1', [copyId])).rows[0];
  ok('assigned copy can still be renamed without changing its program', r.status === 200 && renamedCopy?.name === 'Sec Plan Copy v2' && Number(renamedCopy?.weeks) === 3 && renamedCopyDays.length === 1 && renamedCopyDays[0]?.name === 'Push Edited' && Number(renamedCopyRx?.sets) === 4 && Number(renamedCopyRx?.load_kg) === 50 && Number(renamedCopyRx?.rest_sec) === 90, `${r.status} ${JSON.stringify(renamedCopy)} ${JSON.stringify(renamedCopyDays)} ${JSON.stringify(renamedCopyRx)}`);

  // --- Export: CSV injection neutralised, rate limited ---
  const cSession = (await db.query(`SELECT ws.id AS sid FROM workout_sessions ws JOIN assignments a ON a.id = ws.assignment_id JOIN mesocycles m ON m.id = a.mesocycle_id WHERE m.workspace_id = $1 AND ws.athlete_id = $2 AND ws.status = 'done' LIMIT 1`, [wsA, idC])).rows[0];
  ok('done session available for export', !!cSession?.sid);
  await db.query(`UPDATE workout_sessions SET note = $1 WHERE id = $2`, [`=HYPERLINK("http://evil.example","x")`, cSession.sid]);
  let exportStatuses = [], lastExport = null;
  for (let i = 0; i < 11; i++) {
    const rr = await C.req('/api/export');
    exportStatuses.push(rr.status);
    lastExport = rr;
    if (i === 0) ok('export CSV neutralises formula injection', rr.text.includes(`"'=HYPERLINK`) && !rr.text.includes('\n"=HYPERLINK'), rr.text.split('\n').find((l) => l.includes('HYPERLINK'))?.slice(0, 120));
  }
  ok('export rate limited after 10 requests', exportStatuses.slice(0, 10).every((s) => s === 200) && exportStatuses[10] === 429, exportStatuses.join(','));
  ok('export 429 sets Retry-After', !!lastExport?.headers.get('retry-after'));

  // --- Signed-in password change ---
  const CHANGE_PASS = 'mitora-secure-test-9x-next';
  r = await C.req('/settings');
  ok('settings shows signed-in password change form', r.status === 200 && r.text.includes('name="currentPassword"') && r.text.includes('id="new-password"') && r.text.includes('name="confirm"') && plainText(r.text).includes('Update password'), `status ${r.status}`);

  const cAuthBefore = (await db.query('SELECT password_hash FROM users WHERE id = $1', [idC])).rows[0];
  const cCookieBefore = C.cookies.get('mitora_session') ?? '';
  const resetTokenBeforeChange = `sec-reset-before-change-${RUN}-token`;
  await db.query(
    `INSERT INTO auth_tokens (id,user_id,purpose,token_hash,expires_at)
     VALUES ($1,$2,'reset',$3, now() + interval '1 hour')`,
    [`tok_sec_before_${RUN}`, idC, createHash('sha256').update(resetTokenBeforeChange).digest('hex')],
  );
  const C2 = new Client('10.99.0.6');
  r = await submit(C2, '/login', 0, { email: EMAIL_C, password: PASS });
  ok('second athlete session logs in before password change', r.status === 303 && r.location.includes('/today'), `${r.status} ${r.location}`);

  r = await submit(C, '/settings', 'name="currentPassword"', {
    currentPassword: 'wrong-current-pass',
    password: CHANGE_PASS,
    confirm: CHANGE_PASS,
  });
  const cAuthAfterWrong = (await db.query('SELECT password_hash FROM users WHERE id = $1', [idC])).rows[0];
  ok('password change rejects wrong current password', r.text.includes('Current password is incorrect.') && cAuthAfterWrong?.password_hash === cAuthBefore?.password_hash, `${r.status} ${r.text.slice(0, 240)}`);

  r = await submit(C, '/settings', 'name="currentPassword"', {
    currentPassword: PASS,
    password: 'short',
    confirm: 'short',
  });
  ok('password change enforces password policy', r.text.includes('Password must be at least 10 characters.'), `${r.status} ${r.text.slice(0, 240)}`);

  r = await submit(C, '/settings', 'name="currentPassword"', {
    currentPassword: PASS,
    password: CHANGE_PASS,
    confirm: `${CHANGE_PASS}-different`,
  });
  ok('password change rejects mismatched confirmation', r.text.includes('New passwords do not match.'), `${r.status} ${r.text.slice(0, 240)}`);

  r = await submit(C, '/settings', 'name="currentPassword"', {
    currentPassword: PASS,
    password: PASS,
    confirm: PASS,
  });
  ok('password change rejects reusing the current password', r.text.includes('New password must be different from your current password.'), `${r.status} ${r.text.slice(0, 240)}`);

  r = await submit(C, '/settings', 'name="currentPassword"', {
    currentPassword: PASS,
    password: CHANGE_PASS,
    confirm: CHANGE_PASS,
  });
  const cAuthAfter = (await db.query('SELECT password_hash FROM users WHERE id = $1', [idC])).rows[0];
  const cSessionsAfter = (await db.query('SELECT count(*)::int AS n FROM sessions_auth WHERE user_id = $1', [idC])).rows[0]?.n;
  const cTokensAfter = (await db.query('SELECT count(*)::int AS n FROM auth_tokens WHERE user_id = $1', [idC])).rows[0]?.n;
  const cCookieAfter = C.cookies.get('mitora_session') ?? '';
  ok('signed-in password change updates hash and rotates the current session', r.status === 200 && (r.text.includes('"ok":true') || r.text.includes('Password updated.')) && cAuthAfter?.password_hash !== cAuthBefore?.password_hash && !!cCookieAfter && cCookieAfter !== cCookieBefore && cSessionsAfter === 1 && cTokensAfter === 0, `${r.status} ${r.text.slice(0, 220)} hashChanged=${cAuthAfter?.password_hash !== cAuthBefore?.password_hash} cookieRotated=${cCookieAfter !== cCookieBefore} sessions=${cSessionsAfter} tokens=${cTokensAfter}`);

  r = await C.req('/settings');
  ok('password change keeps the current browser signed in', r.status === 200 && r.text.includes(EMAIL_C), `${r.status} ${r.location}`);

  const oldC = new Client('10.99.0.10');
  oldC.cookies.set('mitora_session', cCookieBefore);
  r = await oldC.req('/settings');
  ok('old password session token is rejected after rotation', r.status >= 300 && r.status < 400 && r.location.includes('/login'), `${r.status} ${r.location}`);

  r = await C2.req('/settings');
  ok('password change revokes other signed-in sessions', r.status >= 300 && r.status < 400 && r.location.includes('/login'), `${r.status} ${r.location}`);

  r = await submit(new Client('10.99.0.11'), `/reset-password?token=${resetTokenBeforeChange}`, 'name="token"', {
    password: 'mitora-reset-after-pass-9x',
    confirm: 'mitora-reset-after-pass-9x',
  });
  ok('password change invalidates outstanding reset links', r.status === 200 && r.text.includes('This password reset link is invalid or has expired.'), `${r.status} ${r.text.slice(0, 220)}`);

  const loginAfterChange = new Client('10.99.0.9');
  r = await submit(loginAfterChange, '/login', 0, { email: EMAIL_C, password: PASS });
  ok('old password fails after signed-in password change', r.status === 200 && r.text.includes('Invalid email or password.'), `${r.status} ${r.text.slice(0, 220)}`);
  r = await submit(loginAfterChange, '/login', 0, { email: EMAIL_C, password: CHANGE_PASS });
  ok('new password logs in after signed-in password change', r.status === 303 && r.location.includes('/today'), `${r.status} ${r.location}`);

  // --- Delete account requires matching email and password ---
  const delPick = (f) => f.includes('Delete my account');
  r = await submit(B, '/settings', delPick, { confirm: EMAIL_B, password: 'wrong-password-xx' });
  ok('delete account rejects wrong password', r.text.includes('Password is incorrect.'), r.text.slice(0, 250));
  r = await submit(B, '/settings', delPick, { confirm: 'wrong@example.test', password: PASS });
  ok('delete account rejects wrong email confirmation', r.text.includes('Type the email on your account exactly to confirm.'));
  const stillB = await db.query('SELECT count(*)::int AS n FROM users WHERE id = $1', [idB]);
  ok('account still exists after failed deletes', stillB.rows[0].n === 1);
  r = await submit(B, '/settings', delPick, { confirm: EMAIL_B, password: PASS });
  ok('delete account succeeds with email + password', r.status === 303 && r.location.includes('deleted=1'), `${r.status} ${r.location}`);
  const goneB = await db.query('SELECT count(*)::int AS n FROM users WHERE id = $1', [idB]);
  ok('deleted account removed from DB', goneB.rows[0].n === 0);
  ok('deleted account session cookie cleared', !B.cookies.has('mitora_session'));

  // --- Delete account that owns freeform sessions ---
  r = await submit(A, '/settings', delPick, { confirm: EMAIL_A, password: PASS });
  ok('delete account with freeform sessions succeeds', r.status === 303 && r.location.includes('deleted=1'), `${r.status} ${r.location} ${r.text.slice(0, 140)}`);
  const goneA = (await db.query(
    `SELECT
       (SELECT count(*)::int FROM users WHERE id = $1) AS users,
       (SELECT count(*)::int FROM workout_sessions WHERE athlete_id = $1) AS sessions,
       (SELECT count(*)::int FROM session_exercises se JOIN workout_sessions s ON s.id = se.session_id WHERE s.athlete_id = $1) AS exercise_rows,
       (SELECT count(*)::int FROM workspaces WHERE owner_id = $1) AS workspaces`,
    [idA],
  )).rows[0];
  ok('deleting account removes freeform sessions and workspaces', goneA.users === 0 && goneA.sessions === 0 && goneA.exercise_rows === 0 && goneA.workspaces === 0, JSON.stringify(goneA));
} catch (err) {
  fail++;
  console.error('SCRIPT ERROR', err);
} finally {
  try { await cleanup(); } catch (e) { fail++; console.error('CLEANUP ERROR', e); }
  try { await db.end(); } catch {}
  console.log(`\nRESULT pass=${pass} fail=${fail}`);
  process.exit(fail ? 1 : 0);
}
