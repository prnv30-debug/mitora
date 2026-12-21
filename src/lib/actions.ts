'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { query, queryOne, queryRun, withTx, uid, todayDate, inviteCode } from './db';
import {
  createSession,
  destroySession,
  replaceSession,
  getAuthUser,
  hashPassword,
  verifyPassword,
  DUMMY_PASSWORD_HASH,
} from './auth';
import { ensureBuiltinExercises, createPersonalWorkspace } from './seed';
import { computeProgression, roundLoad } from './engine/progression';
import { getLastSessionSetsForPrescription } from './queries';
import { clientIp, rateLimitDb } from './rate-limit';
import { isEmailConfigured } from './email';
import {
  hashAuthToken,
  issueAuthToken,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from './email-auth';

export type ActionState = { error?: string; ok?: boolean; message?: string };

const emailSchema = z
  .string()
  .max(254)
  .email()
  .transform((v) => v.toLowerCase().trim());

const COMMON_PASSWORDS = new Set([
  'password123', 'password1234', 'password12345', '1234567890', '12345678910',
  'qwertyuiop', 'qwerty12345', 'iloveyou123', 'letmein1234', 'welcome1234',
  'admin12345', 'abc1234567', 'mitora1234', 'mitora12345', 'football123',
]);

const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters.')
  .max(72, 'Password must be at most 72 characters.')
  .refine((v) => Buffer.byteLength(v, 'utf8') <= 72, 'Password is too long.')
  .refine((v) => !COMMON_PASSWORDS.has(v.toLowerCase()), 'That password is too common. Pick something unique.');

const loginPasswordSchema = z.string().max(200);

const authTokenSchema = z.string().min(20).max(200).regex(/^[A-Za-z0-9_-]+$/);

const INVALID_RESET_LINK = 'This password reset link is invalid or has expired. Request a new one.';
const INVALID_VERIFY_LINK =
  'This verification link is invalid or has expired. Request a new one from Settings.';

function cleanName(value: unknown, max: number): string {
  return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function isIntIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isFiniteIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

const PAIN_VALUES = new Set(['none', 'mild', 'sharp']);

export async function registerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ip = await clientIp();
  const rl = await rateLimitDb(`register:${ip}`, 6, 60 * 60);
  if (!rl.ok) {
    return { error: `Too many sign-up attempts. Try again in ${Math.ceil(rl.retryInSec / 60)} min.` };
  }
  const name = cleanName(formData.get('name'), 100);
  const emailRaw = String(formData.get('email') ?? '');
  const passwordRaw = String(formData.get('password') ?? '');
  if (name.length < 2) return { error: 'Name is too short.' };
  const emailParsed = emailSchema.safeParse(emailRaw);
  if (!emailParsed.success) return { error: 'Enter a valid email.' };
  const passParsed = passwordSchema.safeParse(passwordRaw);
  if (!passParsed.success) return { error: passParsed.error.issues[0]?.message ?? 'Invalid password.' };
  const email = emailParsed.data;

  const existing = await queryOne<{ id: string }>('SELECT id FROM users WHERE email = $1', [email]);
  if (existing) return { error: 'An account with this email already exists.' };

  await ensureBuiltinExercises();
  const userId = uid('usr');
  const passwordHash = await hashPassword(passParsed.data);
  const verificationRequired = isEmailConfigured();
  try {
    await withTx(async (client) => {
      await client.query(
        'INSERT INTO users (id,name,email,password_hash,email_verification_required) VALUES ($1,$2,$3,$4,$5)',
        [userId, name, email, passwordHash, verificationRequired],
      );
      await createPersonalWorkspace(client, userId, name);
    });
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      return { error: 'An account with this email already exists.' };
    }
    throw err;
  }
  await createSession(userId);
  if (verificationRequired) {
    try {
      const token = await issueAuthToken(userId, 'verify');
      const sent = await sendVerificationEmail({ name, email }, token);
      if (!sent) console.error('[auth] verification email delivery failed');
    } catch {
      console.error('[auth] verification email setup failed');
    }
  }
  redirect('/today');
}

export async function requestPasswordResetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  if (!isEmailConfigured()) {
    return { error: 'Password reset is not available right now.' };
  }
  const emailParsed = emailSchema.safeParse(String(formData.get('email') ?? ''));
  if (!emailParsed.success) return { error: 'Enter a valid email address.' };
  const email = emailParsed.data;
  const ip = await clientIp();
  const byIp = await rateLimitDb(`reset-request-ip:${ip}`, 5, 15 * 60);
  const byEmail = await rateLimitDb(`reset-request-email:${email}`, 3, 15 * 60);
  if (!byIp.ok || !byEmail.ok) {
    const wait = Math.max(byIp.ok ? 0 : byIp.retryInSec, byEmail.ok ? 0 : byEmail.retryInSec);
    return {
      error: `Too many password reset requests. Try again in ${Math.max(1, Math.ceil(wait / 60))} min.`,
    };
  }

  const row = await queryOne<{ id: string; name: string; email: string }>(
    'SELECT id, name, email FROM users WHERE email = $1',
    [email],
  );
  if (row) {
    try {
      const token = await issueAuthToken(row.id, 'reset');
      const sent = await sendPasswordResetEmail({ name: row.name, email: row.email }, token);
      if (!sent) console.error('[auth] password reset email delivery failed');
    } catch {
      console.error('[auth] password reset request failed');
    }
  }
  return {
    ok: true,
    message: 'If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.',
  };
}

export async function resetPasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tokenParsed = authTokenSchema.safeParse(String(formData.get('token') ?? ''));
  if (!tokenParsed.success) return { error: INVALID_RESET_LINK };
  const passParsed = passwordSchema.safeParse(String(formData.get('password') ?? ''));
  if (!passParsed.success) {
    return { error: passParsed.error.issues[0]?.message ?? 'Invalid password.' };
  }
  if (String(formData.get('confirm') ?? '') !== passParsed.data) {
    return { error: 'Passwords do not match.' };
  }

  const ip = await clientIp();
  const rl = await rateLimitDb(`reset-consume:${ip}`, 10, 15 * 60);
  if (!rl.ok) {
    return { error: `Too many attempts. Try again in ${Math.max(1, Math.ceil(rl.retryInSec / 60))} min.` };
  }
  const tokenHash = hashAuthToken(tokenParsed.data);
  const passwordHash = await hashPassword(passParsed.data);
  const consumed = await withTx(async (client) => {
    const token = await client.query<{ user_id: string }>(
      `SELECT user_id FROM auth_tokens
       WHERE token_hash = $1 AND purpose = 'reset' AND expires_at > now()
       FOR UPDATE`,
      [tokenHash],
    );
    const userId = token.rows[0]?.user_id;
    if (!userId) return false;
    const updated = await client.query(
      `UPDATE users
       SET password_hash = $1, email_verified_at = COALESCE(email_verified_at, now()),
           email_verification_required = false
       WHERE id = $2`,
      [passwordHash, userId],
    );
    if (updated.rowCount !== 1) return false;
    await client.query('DELETE FROM sessions_auth WHERE user_id = $1', [userId]);
    await client.query('DELETE FROM auth_tokens WHERE user_id = $1', [userId]);
    return true;
  });
  if (!consumed) return { error: INVALID_RESET_LINK };
  await destroySession();
  redirect('/login?reset=1');
}

export async function verifyEmailAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tokenParsed = authTokenSchema.safeParse(String(formData.get('token') ?? ''));
  if (!tokenParsed.success) return { error: INVALID_VERIFY_LINK };

  const ip = await clientIp();
  const rl = await rateLimitDb(`verify-consume:${ip}`, 20, 15 * 60);
  if (!rl.ok) {
    return { error: `Too many attempts. Try again in ${Math.max(1, Math.ceil(rl.retryInSec / 60))} min.` };
  }
  const tokenHash = hashAuthToken(tokenParsed.data);
  const verified = await withTx(async (client) => {
    const token = await client.query<{ user_id: string }>(
      `SELECT user_id FROM auth_tokens
       WHERE token_hash = $1 AND purpose = 'verify' AND expires_at > now()
       FOR UPDATE`,
      [tokenHash],
    );
    const userId = token.rows[0]?.user_id;
    if (!userId) return false;
    const updated = await client.query(
      `UPDATE users
       SET email_verified_at = COALESCE(email_verified_at, now()),
           email_verification_required = false
       WHERE id = $1`,
      [userId],
    );
    if (updated.rowCount !== 1) return false;
    await client.query("DELETE FROM auth_tokens WHERE user_id = $1 AND purpose = 'verify'", [userId]);
    return true;
  });
  if (!verified) return { error: INVALID_VERIFY_LINK };
  revalidatePath('/', 'layout');
  redirect('/verify-email?done=1');
}

export async function resendVerificationAction(): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  if (!isEmailConfigured()) {
    return { error: 'Email verification is not available right now.' };
  }
  if (user.emailVerified) return { ok: true, message: 'Your email is already verified.' };

  const rl = await rateLimitDb(`verify-resend:${user.id}`, 3, 15 * 60);
  if (!rl.ok) {
    return {
      error: `Too many verification emails requested. Try again in ${Math.max(1, Math.ceil(rl.retryInSec / 60))} min.`,
    };
  }
  try {
    const token = await issueAuthToken(user.id, 'verify');
    const sent = await sendVerificationEmail({ name: user.name, email: user.email }, token);
    if (!sent) return { error: 'We could not send the verification email. Try again shortly.' };
  } catch {
    console.error('[auth] verification resend failed');
    return { error: 'We could not send the verification email. Try again shortly.' };
  }
  return { ok: true, message: 'Verification email sent. Check your inbox and spam folder.' };
}

export async function loginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const emailParsed = emailSchema.safeParse(String(formData.get('email') ?? ''));
  const passParsed = loginPasswordSchema.safeParse(String(formData.get('password') ?? ''));
  if (!emailParsed.success || !passParsed.success) return { error: 'Invalid email or password.' };
  const email = emailParsed.data;
  const password = passParsed.data;
  const ip = await clientIp();

  const byAccount = await rateLimitDb(`login:${email}`, 20, 15 * 60);
  const byIp = await rateLimitDb(`login-ip:${ip}`, 60, 10 * 60);
  const byPair = await rateLimitDb(`login:${ip}:${email}`, 8, 10 * 60);
  if (!byPair.ok || !byAccount.ok || !byIp.ok) {
    const wait = Math.max(byPair.ok ? 0 : byPair.retryInSec, byAccount.ok ? 0 : byAccount.retryInSec, byIp.ok ? 0 : byIp.retryInSec);
    return { error: `Too many attempts. Try again in ${Math.max(1, Math.ceil(wait / 60))} min.` };
  }

  const row = await queryOne<{ id: string; password_hash: string }>(
    'SELECT id, password_hash FROM users WHERE email = $1',
    [email],
  );
  const okPassword = await verifyPassword(password, row?.password_hash ?? DUMMY_PASSWORD_HASH);
  if (!row || !okPassword) {
    return { error: 'Invalid email or password.' };
  }
  await replaceSession(row.id);
  redirect('/today');
}

export async function logoutAction() {
  await destroySession();
  redirect('/login');
}

export async function createWorkspaceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`ws-create:${user.id}`, 10, 60 * 60);
  if (!rl.ok) return { error: 'You are creating workspaces too quickly. Try again later.' };
  const name = cleanName(formData.get('name'), 80);
  if (name.length < 2) return { error: 'Workspace name is too short.' };
  const wsId = uid('ws');
  await queryRun('INSERT INTO workspaces (id,name,owner_id,invite_code) VALUES ($1,$2,$3,$4)', [
    wsId, name, user.id, inviteCode(),
  ]);
  await queryRun('INSERT INTO memberships (id,workspace_id,user_id,role) VALUES ($1,$2,$3,$4)', [
    uid('mem'), wsId, user.id, 'coach',
  ]);
  revalidatePath('/', 'layout');
  redirect('/coach');
}

export async function joinWorkspaceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const ip = await clientIp();
  const byIp = await rateLimitDb(`join:${ip}`, 10, 10 * 60);
  const byUser = await rateLimitDb(`join-user:${user.id}`, 20, 60 * 60);
  if (!byIp.ok || !byUser.ok) {
    const wait = Math.max(byIp.ok ? 0 : byIp.retryInSec, byUser.ok ? 0 : byUser.retryInSec);
    return { error: `Too many invite attempts. Try again in ${Math.max(1, Math.ceil(wait / 60))} min.` };
  }
  const code = String(formData.get('inviteCode') ?? '').trim().toLowerCase();
  if (!code) return { error: 'Invite code is required.' };
  if (!/^[a-z0-9]{6,32}$/.test(code)) return { error: 'Invite code not found.' };
  const ws = await queryOne<{ id: string }>('SELECT id FROM workspaces WHERE lower(invite_code) = $1', [code]);
  if (!ws) return { error: 'Invite code not found.' };
  const exists = await queryOne<{ id: string }>('SELECT id FROM memberships WHERE workspace_id = $1 AND user_id = $2', [
    ws.id, user.id,
  ]);
  if (!exists) {
    await queryRun('INSERT INTO memberships (id,workspace_id,user_id,role) VALUES ($1,$2,$3,$4)', [
      uid('mem'), ws.id, user.id, 'athlete',
    ]);
  }
  revalidatePath('/', 'layout');
  redirect('/today');
}

const rxSchema = z.object({
  exerciseId: z.string().min(1),
  sets: z.coerce.number().int().min(1).max(10),
  repMin: z.coerce.number().int().min(1).max(50),
  repMax: z.coerce.number().int().min(1).max(50),
  loadKg: z.coerce.number().min(0).max(1000),
  stepKg: z.coerce.number().min(0).max(100),
  restSec: z.coerce.number().int().min(30).max(600),
});

function rirCurve(weeks: number): number[] {
  // Deload is the final week and lives outside the array; targets fall 3 → 2 → 1.
  const trainingWeeks = Math.max(1, weeks - 1);
  return Array.from({ length: trainingWeeks }, (_, i) => {
    const pos = i / Math.max(trainingWeeks - 1, 1);
    if (pos < 0.34) return 3;
    if (pos < 0.67) return 2;
    return 1;
  });
}

export async function createMesocycleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`meso-create:${user.id}`, 30, 60 * 60);
  if (!rl.ok) return { error: 'You are building blocks too quickly. Try again later.' };
  const workspaceId = String(formData.get('workspaceId') ?? '');
  const name = cleanName(formData.get('name'), 120);
  const weeks = Math.max(3, Math.min(8, Math.trunc(Number(formData.get('weeks') ?? 5)) || 5));
  const dayNames = (formData.getAll('dayName') as string[])
    .map((s) => cleanName(s, 60))
    .filter(Boolean);
  if (!name) return { error: 'Mesocycle name is required.' };
  if (dayNames.length === 0) return { error: 'Add at least one training day.' };
  if (dayNames.length > 14) return { error: 'A block can have at most 14 training days.' };

  const membership = await queryOne<{ role: string }>(
    'SELECT role FROM memberships WHERE workspace_id = $1 AND user_id = $2',
    [workspaceId, user.id],
  );
  if (!membership) return { error: 'Workspace not found.' };
  if (membership.role !== 'coach') return { error: 'Only workspace coaches can build blocks.' };

  const payloads = formData.getAll('dayPayload') as string[];
  const parsedDays: Array<Array<z.infer<typeof rxSchema>>> = [];
  const exerciseIds = new Set<string>();
  for (let di = 0; di < dayNames.length; di++) {
    let items: unknown[] = [];
    try {
      const raw = JSON.parse(payloads[di] ?? '[]') as unknown;
      items = Array.isArray(raw) ? raw : [];
    } catch {
      items = [];
    }
    if (items.length > 20) return { error: `Day ${di + 1} has too many exercises.` };
    const rows: Array<z.infer<typeof rxSchema>> = [];
    for (const item of items) {
      const parsed = rxSchema.safeParse(item);
      if (parsed.success) rows.push(parsed.data);
    }
    if (rows.length === 0) return { error: `Add at least one exercise to day ${di + 1}.` };
    for (const row of rows) exerciseIds.add(row.exerciseId);
    parsedDays.push(rows);
  }

  const validExercises = await query<{ id: string }>(
    'SELECT id FROM exercises WHERE id = ANY($1::text[]) AND (is_builtin OR workspace_id = $2)',
    [[...exerciseIds], workspaceId],
  );
  if (validExercises.length !== exerciseIds.size) {
    return { error: 'One of those exercises is not available in this workspace.' };
  }

  const mesoId = uid('meso');
  await ensureBuiltinExercises();
  await queryRun(
    'INSERT INTO mesocycles (id,workspace_id,name,weeks,goal,created_by) VALUES ($1,$2,$3,$4,$5,$6)',
    [mesoId, workspaceId, name, weeks, 'hypertrophy', user.id],
  );

  for (let di = 0; di < dayNames.length; di++) {
    const dayId = uid('day');
    await queryRun('INSERT INTO days (id,mesocycle_id,name,order_index) VALUES ($1,$2,$3,$4)', [
      dayId, mesoId, dayNames[di], di,
    ]);
    const rows = parsedDays[di]!;
    for (let li = 0; li < rows.length; li++) {
      const v = rows[li]!;
      await queryRun(
        `INSERT INTO prescriptions
           (id,day_id,exercise_id,order_index,sets,rep_min,rep_max,rir_by_week,load_kg,step_kg,rest_sec)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          uid('rx'), dayId, v.exerciseId, li, v.sets,
          Math.min(v.repMin, v.repMax), Math.max(v.repMin, v.repMax),
          JSON.stringify(rirCurve(weeks)), v.loadKg, v.stepKg, v.restSec,
        ],
      );
    }
  }

  revalidatePath('/plan');
  revalidatePath('/coach');
  redirect(`/plan/${mesoId}`);
}

export async function assignMesocycleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`assign:${user.id}`, 120, 60 * 60);
  if (!rl.ok) return { error: 'Too many assignments. Try again later.' };
  const mesocycleId = String(formData.get('mesocycleId') ?? '');
  const athleteId = String(formData.get('athleteId') ?? '');
  const startDate = String(formData.get('startDate') ?? todayDate());
  if (!mesocycleId || !athleteId) return { error: 'Missing assignment fields.' };
  if (!isCalendarDate(startDate)) return { error: 'Start date is invalid.' };

  const meso = await queryOne<{ id: string; workspace_id: string; role: string }>(
    `SELECT m.id, m.workspace_id, mem.role FROM mesocycles m
     JOIN memberships mem ON mem.workspace_id = m.workspace_id
     WHERE m.id = $1 AND mem.user_id = $2`,
    [mesocycleId, user.id],
  );
  if (!meso) return { error: 'Mesocycle not found.' };
  if (meso.role !== 'coach') return { error: 'Only workspace coaches can assign blocks.' };

  const athleteOk = await queryOne<{ user_id: string }>(
    'SELECT user_id FROM memberships WHERE workspace_id = $1 AND user_id = $2',
    [meso.workspace_id, athleteId],
  );
  if (!athleteOk) return { error: 'That athlete is not in this workspace.' };

  await queryRun(
    `UPDATE assignments SET active = false
     WHERE athlete_id = $1 AND active
       AND mesocycle_id IN (SELECT id FROM mesocycles WHERE workspace_id = $2)`,
    [athleteId, meso.workspace_id],
  );
  await queryRun(
    'INSERT INTO assignments (id,mesocycle_id,athlete_id,start_date,active) VALUES ($1,$2,$3,$4,true)',
    [uid('asgn'), mesocycleId, athleteId, startDate],
  );
  revalidatePath('/plan');
  revalidatePath('/coach');
  revalidatePath('/today');
  return { ok: true };
}

export async function startWorkoutAction(): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`workout-start:${user.id}`, 60, 60 * 60);
  if (!rl.ok) redirect('/today');

  const existing = await queryOne<{ id: string }>(
    `SELECT id FROM workout_sessions
     WHERE athlete_id = $1 AND status = 'in_progress'
     ORDER BY started_at DESC NULLS LAST LIMIT 1`,
    [user.id],
  );
  if (existing) redirect(`/workout/${existing.id}`);

  const sessionId = uid('ses');
  await queryRun(
    `INSERT INTO workout_sessions (id,athlete_id,date,status,started_at)
     VALUES ($1,$2,$3,'in_progress',now())`,
    [sessionId, user.id, todayDate()],
  );
  revalidatePath('/today');
  redirect(`/workout/${sessionId}`);
}

export async function addWorkoutExerciseAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sessionId = String(formData.get('sessionId') ?? '');
  const exerciseId = String(formData.get('exerciseId') ?? '');
  if (!sessionId || !exerciseId) return;
  const rl = await rateLimitDb(`workout-ex:${user.id}`, 300, 15 * 60);
  if (!rl.ok) return;

  const session = await queryOne<{ id: string }>(
    `SELECT id FROM workout_sessions
     WHERE id = $1 AND athlete_id = $2 AND status = 'in_progress' AND day_id IS NULL`,
    [sessionId, user.id],
  );
  if (!session) return;

  const exercise = await queryOne<{ id: string }>(
    `SELECT e.id FROM exercises e
     WHERE e.id = $1
       AND (e.is_builtin OR e.workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = $2))`,
    [exerciseId, user.id],
  );
  if (!exercise) return;

  await withTx(async (client) => {
    const order = await client.query<{ next: number }>(
      'SELECT COALESCE(MAX(order_index) + 1, 0)::int AS next FROM session_exercises WHERE session_id = $1',
      [sessionId],
    );
    await client.query(
      `INSERT INTO session_exercises (id,session_id,exercise_id,order_index)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (session_id, exercise_id) DO NOTHING`,
      [uid('sex'), sessionId, exerciseId, order.rows[0]?.next ?? 0],
    );
  });
  revalidatePath(`/workout/${sessionId}`);
}

export async function removeWorkoutExerciseAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sessionId = String(formData.get('sessionId') ?? '');
  const sessionExerciseId = String(formData.get('sessionExerciseId') ?? '');
  if (!sessionId || !sessionExerciseId) return;

  const row = await queryOne<{ id: string }>(
    `SELECT se.id FROM session_exercises se
     JOIN workout_sessions s ON s.id = se.session_id
     WHERE se.id = $1 AND se.session_id = $2 AND s.athlete_id = $3
       AND s.status = 'in_progress' AND s.day_id IS NULL`,
    [sessionExerciseId, sessionId, user.id],
  );
  if (!row) return;
  await queryRun(
    `DELETE FROM session_exercises se
     WHERE se.id = $1 AND NOT EXISTS (
       SELECT 1 FROM set_logs sl WHERE sl.session_exercise_id = se.id
     )`,
    [sessionExerciseId],
  );
  revalidatePath(`/workout/${sessionId}`);
}

export async function discardWorkoutAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sessionId = String(formData.get('sessionId') ?? '');
  if (!sessionId) redirect('/today');
  await queryRun(
    `DELETE FROM workout_sessions
     WHERE id = $1 AND athlete_id = $2 AND status = 'in_progress' AND day_id IS NULL`,
    [sessionId, user.id],
  );
  revalidatePath('/today');
  revalidatePath('/progress');
  redirect('/today');
}

export async function startSessionAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const assignmentId = String(formData.get('assignmentId') ?? '');
  const dayId = String(formData.get('dayId') ?? '');
  const week = Math.trunc(Number(formData.get('week') ?? 1));
  const date = String(formData.get('date') ?? todayDate());
  if (!isCalendarDate(date) || !Number.isInteger(week) || week < 1 || week > 52) redirect('/today');

  const live = await queryOne<{ id: string }>(
    `SELECT id FROM workout_sessions
     WHERE athlete_id = $1 AND status = 'in_progress'
     ORDER BY started_at DESC NULLS LAST LIMIT 1`,
    [user.id],
  );
  if (live) redirect(`/workout/${live.id}`);

  const assignment = await queryOne<{ id: string; mesocycle_id: string; weeks: number; start_date: string }>(
    `SELECT a.id, a.mesocycle_id, m.weeks, a.start_date
     FROM assignments a JOIN mesocycles m ON m.id = a.mesocycle_id
     WHERE a.id = $1 AND a.athlete_id = $2 AND a.active`,
    [assignmentId, user.id],
  );
  if (!assignment) redirect('/today');
  if (week > Number(assignment.weeks)) redirect('/today');
  const startMs = new Date(`${String(assignment.start_date).slice(0, 10)}T00:00:00Z`).getTime();
  const dateMs = new Date(`${date}T00:00:00Z`).getTime();
  if (dateMs < startMs || dateMs > startMs + (Number(assignment.weeks) * 7 + 7) * 86400000) {
    redirect('/today');
  }

  const day = await queryOne<{ id: string }>(
    'SELECT id FROM days WHERE id = $1 AND mesocycle_id = $2',
    [dayId, assignment.mesocycle_id],
  );
  if (!day) redirect('/today');

  const existing = await queryOne<{ id: string }>(
    `SELECT id FROM workout_sessions
     WHERE assignment_id = $1 AND day_id = $2 AND week = $3 AND date = $4
       AND status IN ('planned','in_progress')
     LIMIT 1`,
    [assignmentId, dayId, week, date],
  );

  if (existing) {
    await queryRun(
      "UPDATE workout_sessions SET status = 'in_progress', started_at = COALESCE(started_at, now()) WHERE id = $1",
      [existing.id],
    );
    redirect(`/workout/${existing.id}`);
  }

  const sessionId = uid('ses');
  await queryRun(
    `INSERT INTO workout_sessions
       (id,assignment_id,athlete_id,mesocycle_id,week,day_id,date,status,started_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'in_progress',now())`,
    [sessionId, assignmentId, user.id, assignment.mesocycle_id, week, dayId, date],
  );
  revalidatePath('/today');
  redirect(`/workout/${sessionId}`);
}

export async function logSetAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sessionId = String(formData.get('sessionId') ?? '');
  const prescriptionId = String(formData.get('prescriptionId') ?? '');
  const exerciseId = String(formData.get('exerciseId') ?? '');
  const setIndex = Number(formData.get('setIndex'));
  const weightKg = Number(formData.get('weightKg'));
  const reps = Number(formData.get('reps'));
  const rir = Number(formData.get('rir'));
  const painRaw = String(formData.get('pain') ?? 'none');
  const pain = PAIN_VALUES.has(painRaw) ? painRaw : null;
  if (
    !isIntIn(setIndex, 0, 50) || !isFiniteIn(weightKg, 0, 1000) ||
    !isIntIn(reps, 1, 100) || !isIntIn(rir, 0, 5) || !pain
  ) return;

  const session = await queryOne<{ id: string; status: string; day_id: string }>(
    'SELECT id, status, day_id FROM workout_sessions WHERE id = $1 AND athlete_id = $2',
    [sessionId, user.id],
  );
  if (!session || session.status !== 'in_progress') return;

  const rx = await queryOne<{ sets: number }>(
    'SELECT sets FROM prescriptions WHERE id = $1 AND day_id = $2 AND exercise_id = $3',
    [prescriptionId, session.day_id, exerciseId],
  );
  if (!rx || setIndex >= rx.sets) return;

  await queryRun(
    `INSERT INTO set_logs (id,session_id,prescription_id,exercise_id,set_index,weight_kg,reps,rir,completed,pain,logged_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,$9,now())
     ON CONFLICT (session_id, prescription_id, set_index)
     DO UPDATE SET weight_kg = EXCLUDED.weight_kg, reps = EXCLUDED.reps, rir = EXCLUDED.rir,
       pain = EXCLUDED.pain, completed = true, logged_at = now()`,
    [uid('log'), sessionId, prescriptionId, exerciseId, setIndex, weightKg, reps, rir, pain],
  );
  revalidatePath(`/workout/${sessionId}`);
  revalidatePath('/today');
  revalidatePath('/progress');
}

export async function deleteSetLogAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const logId = String(formData.get('logId') ?? '');
  const row = await queryOne<{ id: string; session_id: string }>(
    `SELECT sl.id, sl.session_id FROM set_logs sl JOIN workout_sessions s ON s.id = sl.session_id
     WHERE sl.id = $1 AND s.athlete_id = $2 AND s.status = 'in_progress'`,
    [logId, user.id],
  );
  if (!row) return;
  await queryRun('DELETE FROM set_logs WHERE id = $1', [logId]);
  revalidatePath(`/workout/${row.session_id}`);
  revalidatePath('/today');
  revalidatePath('/progress');
}

export async function finishSessionAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sessionId = String(formData.get('sessionId') ?? '');
  const noteRaw = String(formData.get('note') ?? '').trim().slice(0, 2000);
  const note = noteRaw || null;
  const session = await queryOne<{ id: string; day_id: string | null; week: number | null; mesocycle_id: string | null }>(
    "SELECT id, day_id, week, mesocycle_id FROM workout_sessions WHERE id = $1 AND athlete_id = $2 AND status = 'in_progress'",
    [sessionId, user.id],
  );
  if (!session) return;

  if (!session.day_id) {
    const logged = await queryOne<{ n: number }>(
      'SELECT COUNT(*)::int AS n FROM set_logs WHERE session_id = $1 AND completed',
      [sessionId],
    );
    if (!logged || logged.n === 0) redirect(`/workout/${sessionId}`);
  }

  if (session.day_id && session.week !== null) {
    const rxs = await query<{
      id: string; rep_min: number; rep_max: number; rir_by_week: number[];
      load_kg: number; step_kg: number;
    }>(
      'SELECT id, rep_min, rep_max, rir_by_week, load_kg, step_kg FROM prescriptions WHERE day_id = $1 ORDER BY order_index',
      [session.day_id],
    );

    for (const rx of rxs) {
      const sets = await query<{ weight_kg: number; reps: number; rir: number; completed: boolean }>(
        'SELECT weight_kg, reps, rir, completed FROM set_logs WHERE session_id = $1 AND prescription_id = $2 ORDER BY set_index',
        [sessionId, rx.id],
      );
      if (sets.length === 0) continue;
      const previous = await getLastSessionSetsForPrescription(rx.id, user.id);
      const decision = computeProgression({
        prescription: {
          repMin: rx.rep_min,
          repMax: rx.rep_max,
          rirByWeek: rx.rir_by_week,
          loadKg: rx.load_kg,
          stepKg: rx.step_kg,
        },
        week: session.week,
        sets: sets.map((x) => ({ weightKg: x.weight_kg, reps: x.reps, rir: x.rir, completed: x.completed })),
        previousSets: previous.map((x) => ({
          weightKg: x.weight_kg, reps: x.reps, rir: x.rir, completed: x.completed,
        })),
      });
      if (decision.action === 'increase' || decision.action === 'reduce') {
        await queryRun('UPDATE prescriptions SET load_kg = $1 WHERE id = $2', [
          roundLoad(decision.nextLoadKg), rx.id,
        ]);
      }
    }
  }

  await queryRun("UPDATE workout_sessions SET status = 'done', finished_at = now(), note = $1 WHERE id = $2", [
    note, sessionId,
  ]);
  revalidatePath('/today');
  revalidatePath('/progress');
  revalidatePath('/coach');
  redirect('/today?done=1');
}

export async function skipSessionAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sessionId = String(formData.get('sessionId') ?? '');
  await queryRun(
    "UPDATE workout_sessions SET status = 'skipped', finished_at = now() WHERE id = $1 AND athlete_id = $2 AND status <> 'done'",
    [sessionId, user.id],
  );
  revalidatePath('/today');
  revalidatePath('/coach');
}

export async function updateLoadAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const prescriptionId = String(formData.get('prescriptionId') ?? '');
  const newLoad = Number(formData.get('newLoadKg'));
  if (!isFiniteIn(newLoad, 0, 1000)) return;
  const row = await queryOne<{ id: string; role: string; assigned: boolean }>(
    `SELECT p.id, mem.role,
       EXISTS (
         SELECT 1 FROM assignments a
         WHERE a.mesocycle_id = m.id AND a.athlete_id = $2
       ) AS assigned
     FROM prescriptions p
     JOIN days d ON d.id = p.day_id
     JOIN mesocycles m ON m.id = d.mesocycle_id
     JOIN memberships mem ON mem.workspace_id = m.workspace_id
     WHERE p.id = $1 AND mem.user_id = $2`,
    [prescriptionId, user.id],
  );
  if (!row || (row.role !== 'coach' && !row.assigned)) return;
  await queryRun('UPDATE prescriptions SET load_kg = $1 WHERE id = $2', [roundLoad(newLoad), prescriptionId]);
  revalidatePath('/plan');
  revalidatePath('/today');
}

export async function deleteAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`delete-account:${user.id}`, 5, 60 * 60);
  if (!rl.ok) return { error: 'Too many attempts. Try again later.' };
  const confirm = String(formData.get('confirm') ?? '').trim().toLowerCase();
  if (confirm !== user.email.toLowerCase()) {
    return { error: 'Type the email on your account exactly to confirm.' };
  }
  const password = String(formData.get('password') ?? '');
  const passParsed = loginPasswordSchema.safeParse(password);
  const hash = await queryOne<{ password_hash: string }>(
    'SELECT password_hash FROM users WHERE id = $1',
    [user.id],
  );
  const ok = passParsed.success && hash
    ? await verifyPassword(passParsed.data, hash.password_hash)
    : false;
  if (!ok) return { error: 'Password is incorrect.' };
  await withTx(async (client) => {
    await client.query('DELETE FROM workout_sessions WHERE athlete_id = $1', [user.id]);
    await client.query('DELETE FROM assignments WHERE athlete_id = $1', [user.id]);
    await client.query(
      `UPDATE mesocycles m SET created_by = w.owner_id
       FROM workspaces w
       WHERE w.id = m.workspace_id AND m.created_by = $1 AND w.owner_id <> $1`,
      [user.id],
    );
    await client.query('DELETE FROM workspaces WHERE owner_id = $1', [user.id]);
    await client.query('DELETE FROM memberships WHERE user_id = $1', [user.id]);
    await client.query('DELETE FROM sessions_auth WHERE user_id = $1', [user.id]);
    await client.query('DELETE FROM users WHERE id = $1', [user.id]);
  });
  await destroySession();
  redirect('/?deleted=1');
}
