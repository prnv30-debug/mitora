import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { queryOne, queryRun, uid } from '@/lib/db';
import { rateLimitDb } from '@/lib/rate-limit';

type SetBody = {
  sessionId?: unknown; prescriptionId?: unknown; sessionExerciseId?: unknown; exerciseId?: unknown;
  setIndex?: unknown; weightKg?: unknown; reps?: unknown; rir?: unknown;
};

function epley(weight: number, reps: number): number {
  if (weight <= 0 || reps <= 0) return 0;
  if (reps === 1) return weight;
  return Math.round(weight * (1 + reps / 30) * 2) / 2;
}

function sameOrigin(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const host = (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '').split(',')[0]?.trim();
  if (!host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

function isJson(req: Request): boolean {
  return (req.headers.get('content-type') ?? '').toLowerCase().includes('application/json');
}

export async function POST(req: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!sameOrigin(req)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  if (!isJson(req)) return NextResponse.json({ error: 'unsupported media type' }, { status: 415 });
  const rl = await rateLimitDb(`log-set:${user.id}`, 400, 5 * 60);
  if (!rl.ok) {
    return NextResponse.json({ error: 'too many requests' }, { status: 429, headers: { 'Retry-After': String(rl.retryInSec) } });
  }

  let body: SetBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }

  const sessionId = typeof body.sessionId === 'string' ? body.sessionId : '';
  const prescriptionId = typeof body.prescriptionId === 'string' ? body.prescriptionId : '';
  const sessionExerciseId = typeof body.sessionExerciseId === 'string' ? body.sessionExerciseId : '';
  const exerciseId = typeof body.exerciseId === 'string' ? body.exerciseId : '';
  const setIndex = Number(body.setIndex);
  const weightKg = Number(body.weightKg);
  const reps = Number(body.reps);
  const rir = Number(body.rir);

  if (!sessionId || !exerciseId || (!prescriptionId && !sessionExerciseId)) {
    return NextResponse.json({ error: 'missing ids' }, { status: 400 });
  }
  if (prescriptionId && sessionExerciseId) {
    return NextResponse.json({ error: 'ambiguous set target' }, { status: 400 });
  }
  if (!Number.isInteger(setIndex) || setIndex < 0 || setIndex > 50 ||
      !Number.isFinite(weightKg) || weightKg < 0 || weightKg > 1000 ||
      !Number.isInteger(reps) || reps < 1 || reps > 100 ||
      !Number.isFinite(rir) || rir < 0 || rir > 10) {
    return NextResponse.json({ error: 'invalid set values' }, { status: 400 });
  }

  const session = await queryOne<{ id: string; status: string; day_id: string | null }>(
    'SELECT id, status, day_id FROM workout_sessions WHERE id = $1 AND athlete_id = $2',
    [sessionId, user.id],
  );
  if (!session) return NextResponse.json({ error: 'not found' }, { status: 404 });
  if (session.status !== 'in_progress') return NextResponse.json({ error: 'session not open' }, { status: 400 });

  if (session.day_id) {
    if (!prescriptionId) return NextResponse.json({ error: 'prescription required' }, { status: 400 });
    const rx = await queryOne<{ id: string; sets: number }>(
      'SELECT id, sets FROM prescriptions WHERE id = $1 AND day_id = $2 AND exercise_id = $3',
      [prescriptionId, session.day_id, exerciseId],
    );
    if (!rx) return NextResponse.json({ error: 'prescription mismatch' }, { status: 400 });
    if (setIndex >= rx.sets) return NextResponse.json({ error: 'set index out of range' }, { status: 400 });
  } else {
    if (!sessionExerciseId) return NextResponse.json({ error: 'exercise required' }, { status: 400 });
    const se = await queryOne<{ id: string; exercise_id: string }>(
      'SELECT id, exercise_id FROM session_exercises WHERE id = $1 AND session_id = $2',
      [sessionExerciseId, sessionId],
    );
    if (!se || se.exercise_id !== exerciseId) {
      return NextResponse.json({ error: 'exercise mismatch' }, { status: 400 });
    }
  }

  const clampedRir = Math.max(0, Math.min(5, Math.round(rir)));
  const best = await queryOne<{ best: number | null }>(
    `SELECT MAX(sl.weight_kg * (1 + sl.reps / 30.0))::float8 AS best
     FROM set_logs sl
     JOIN workout_sessions s ON s.id = sl.session_id
     WHERE s.athlete_id = $1 AND sl.exercise_id = $2 AND sl.completed
       AND sl.session_id <> $3`,
    [user.id, exerciseId, sessionId],
  );

  const id = uid('log');
  const saved = session.day_id
    ? await queryOne<{ id: string }>(
        `INSERT INTO set_logs (id,session_id,prescription_id,exercise_id,set_index,weight_kg,reps,rir,completed,logged_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,now())
         ON CONFLICT (session_id, prescription_id, set_index)
         DO UPDATE SET weight_kg = EXCLUDED.weight_kg, reps = EXCLUDED.reps, rir = EXCLUDED.rir,
           completed = true, logged_at = now()
         RETURNING id`,
        [id, sessionId, prescriptionId, exerciseId, setIndex, weightKg, reps, clampedRir],
      )
    : await queryOne<{ id: string }>(
        `INSERT INTO set_logs (id,session_id,session_exercise_id,exercise_id,set_index,weight_kg,reps,rir,completed,logged_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,now())
         ON CONFLICT (session_id, session_exercise_id, set_index)
         DO UPDATE SET weight_kg = EXCLUDED.weight_kg, reps = EXCLUDED.reps, rir = EXCLUDED.rir,
           completed = true, logged_at = now()
         RETURNING id`,
        [id, sessionId, sessionExerciseId, exerciseId, setIndex, weightKg, reps, clampedRir],
      );

  const estimated = epley(weightKg, reps);
  const priorBest = best?.best ?? null;
  const pr = estimated > 0 && priorBest !== null && estimated > priorBest;
  return NextResponse.json({ ok: true, logId: saved?.id ?? id, e1rm: estimated, pr });
}

export async function DELETE(req: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!sameOrigin(req)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  if (!isJson(req)) return NextResponse.json({ error: 'unsupported media type' }, { status: 415 });

  let body: { logId?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'invalid json' }, { status: 400 });
  }
  const logId = typeof body.logId === 'string' ? body.logId : '';
  if (!logId) return NextResponse.json({ error: 'missing logId' }, { status: 400 });

  const row = await queryOne<{ id: string; status: string }>(
    `SELECT sl.id, s.status FROM set_logs sl
     JOIN workout_sessions s ON s.id = sl.session_id
     WHERE sl.id = $1 AND s.athlete_id = $2`,
    [logId, user.id],
  );
  if (!row) return NextResponse.json({ error: 'not found' }, { status: 404 });
  if (row.status !== 'in_progress') return NextResponse.json({ error: 'session not open' }, { status: 400 });

  await queryRun('DELETE FROM set_logs WHERE id = $1', [logId]);
  return NextResponse.json({ ok: true });
}
