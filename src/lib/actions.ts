'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { query, queryOne, queryRun, withTx, uid, todayDate, inviteCode } from './db';
import { createSession, destroySession, getAuthUser, hashPassword, verifyPassword } from './auth';
import { ensureBuiltinExercises, seedDemoWorkspace } from './seed';
import { computeProgression, roundLoad } from './engine/progression';
import { getLastSessionSetsForPrescription } from './queries';
import { clientIp, rateLimit } from './rate-limit';

export type ActionState = { error?: string; ok?: boolean };

const emailSchema = z.string().email().transform((v) => v.toLowerCase().trim());
const passwordSchema = z.string().min(8, 'Password must be at least 8 characters.');

export async function registerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const rl = rateLimit(`register:${await clientIp()}`, 6, 60 * 60 * 1000);
  if (!rl.ok) {
    return { error: `Too many sign-up attempts. Try again in ${Math.ceil(rl.retryInSec / 60)} min.` };
  }
  const name = String(formData.get('name') ?? '').trim();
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
  await queryRun('INSERT INTO users (id,name,email,password_hash) VALUES ($1,$2,$3,$4)', [
    userId, name, email, passwordHash,
  ]);
  await seedDemoWorkspace(userId, name);
  await createSession(userId);
  redirect('/today');
}

export async function loginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const emailParsed = emailSchema.safeParse(String(formData.get('email') ?? ''));
  const password = String(formData.get('password') ?? '');
  if (!emailParsed.success) return { error: 'Enter a valid email.' };
  const rl = rateLimit(`login:${await clientIp()}:${emailParsed.data}`, 8, 10 * 60 * 1000);
  if (!rl.ok) {
    return { error: `Too many attempts. Try again in ${Math.ceil(rl.retryInSec / 60)} min.` };
  }
  const row = await queryOne<{ id: string; password_hash: string }>(
    'SELECT id, password_hash FROM users WHERE email = $1',
    [emailParsed.data],
  );
  if (!row || !(await verifyPassword(password, row.password_hash))) {
    return { error: 'Invalid email or password.' };
  }
  await createSession(row.id);
  redirect('/today');
}

export async function logoutAction() {
  await destroySession();
  redirect('/login');
}

export async function createWorkspaceAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const name = String(formData.get('name') ?? '').trim();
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
  const code = String(formData.get('inviteCode') ?? '').trim().toLowerCase();
  if (!code) return { error: 'Invite code is required.' };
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
  const workspaceId = String(formData.get('workspaceId') ?? '');
  const name = String(formData.get('name') ?? '').trim();
  const weeks = Math.max(3, Math.min(8, Number(formData.get('weeks') ?? 5)));
  const dayNames = (formData.getAll('dayName') as string[]).map((s) => s.trim()).filter(Boolean);
  if (!name) return { error: 'Mesocycle name is required.' };
  if (dayNames.length === 0) return { error: 'Add at least one training day.' };

  const membership = await queryOne<{ role: string }>(
    'SELECT role FROM memberships WHERE workspace_id = $1 AND user_id = $2',
    [workspaceId, user.id],
  );
  if (!membership) return { error: 'Workspace not found.' };

  const payloads = formData.getAll('dayPayload') as string[];
  const parsedDays: Array<Array<z.infer<typeof rxSchema>>> = [];
  for (let di = 0; di < dayNames.length; di++) {
    let items: unknown[] = [];
    try {
      items = JSON.parse(payloads[di] ?? '[]') as unknown[];
    } catch {
      items = [];
    }
    const rows: Array<z.infer<typeof rxSchema>> = [];
    for (const item of items) {
      const parsed = rxSchema.safeParse(item);
      if (parsed.success) rows.push(parsed.data);
    }
    if (rows.length === 0) return { error: `Add at least one exercise to day ${di + 1}.` };
    parsedDays.push(rows);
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
  const mesocycleId = String(formData.get('mesocycleId') ?? '');
  const athleteId = String(formData.get('athleteId') ?? '');
  const startDate = String(formData.get('startDate') ?? todayDate());
  if (!mesocycleId || !athleteId) return { error: 'Missing assignment fields.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return { error: 'Start date is invalid.' };

  const meso = await queryOne<{ id: string; workspace_id: string }>(
    `SELECT m.id, m.workspace_id FROM mesocycles m
     JOIN memberships mem ON mem.workspace_id = m.workspace_id
     WHERE m.id = $1 AND mem.user_id = $2`,
    [mesocycleId, user.id],
  );
  if (!meso) return { error: 'Mesocycle not found.' };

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

export async function startSessionAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const assignmentId = String(formData.get('assignmentId') ?? '');
  const dayId = String(formData.get('dayId') ?? '');
  const week = Number(formData.get('week') ?? 1);
  const date = String(formData.get('date') ?? todayDate());
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) redirect('/today');

  const assignment = await queryOne<{ id: string; mesocycle_id: string }>(
    'SELECT id, mesocycle_id FROM assignments WHERE id = $1 AND athlete_id = $2 AND active',
    [assignmentId, user.id],
  );
  if (!assignment) redirect('/today');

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
  const setIndex = Number(formData.get('setIndex') ?? 0);
  const weightKg = Number(formData.get('weightKg') ?? 0);
  const reps = Number(formData.get('reps') ?? 0);
  const rir = Math.max(0, Math.min(5, Number(formData.get('rir') ?? 2)));
  const pain = String(formData.get('pain') ?? 'none');

  const session = await queryOne<{ id: string; status: string }>(
    'SELECT id, status FROM workout_sessions WHERE id = $1 AND athlete_id = $2',
    [sessionId, user.id],
  );
  if (!session || session.status === 'done') return;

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
  const sessionId = String(formData.get('sessionId') ?? '');
  const row = await queryOne<{ id: string }>(
    `SELECT sl.id FROM set_logs sl JOIN workout_sessions s ON s.id = sl.session_id
     WHERE sl.id = $1 AND s.athlete_id = $2`,
    [logId, user.id],
  );
  if (row) await queryRun('DELETE FROM set_logs WHERE id = $1', [logId]);
  revalidatePath(`/workout/${sessionId}`);
}

export async function finishSessionAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sessionId = String(formData.get('sessionId') ?? '');
  const note = String(formData.get('note') ?? '').trim() || null;
  const session = await queryOne<{ id: string; day_id: string; week: number; mesocycle_id: string }>(
    'SELECT id, day_id, week, mesocycle_id FROM workout_sessions WHERE id = $1 AND athlete_id = $2',
    [sessionId, user.id],
  );
  if (!session) return;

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
  const newLoad = Number(formData.get('newLoadKg') ?? 0);
  if (!Number.isFinite(newLoad) || newLoad < 0 || newLoad > 1000) return;
  const row = await queryOne<{ id: string }>(
    `SELECT p.id FROM prescriptions p
     JOIN days d ON d.id = p.day_id
     JOIN mesocycles m ON m.id = d.mesocycle_id
     JOIN memberships mem ON mem.workspace_id = m.workspace_id
     WHERE p.id = $1 AND mem.user_id = $2`,
    [prescriptionId, user.id],
  );
  if (!row) return;
  await queryRun('UPDATE prescriptions SET load_kg = $1 WHERE id = $2', [newLoad, prescriptionId]);
  revalidatePath('/plan');
  revalidatePath('/today');
}

export async function deleteAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const confirm = String(formData.get('confirm') ?? '').trim().toLowerCase();
  if (confirm !== user.email.toLowerCase()) {
    return { error: 'Type the email on your account exactly to confirm.' };
  }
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
