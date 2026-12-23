import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { withTx, uid } from '@/lib/db';
import { rateLimitDb } from '@/lib/rate-limit';

type SetBody = {
  sessionId?: unknown; prescriptionId?: unknown; sessionExerciseId?: unknown; exerciseId?: unknown;
  setIndex?: unknown; weightKg?: unknown; reps?: unknown; rir?: unknown;
};

type JsonResult =
  | { ok: true; value: unknown }
  | { ok: false; status: number; error: string };

type LogFailure = { error: string; status: number };
type LogSuccess = { savedId: string; e1rm: number; pr: boolean };

const MAX_BODY_BYTES = 4096;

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
  const forwardedProto = (req.headers.get('x-forwarded-proto') ?? '').split(',')[0]?.trim();
  const requestProto = forwardedProto || new URL(req.url).protocol.replace(':', '');
  try {
    const parsed = new URL(origin);
    return parsed.protocol === `${requestProto}:` && parsed.host === host;
  } catch {
    return false;
  }
}

function isJson(req: Request): boolean {
  return (req.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() === 'application/json';
}

async function readJson(req: Request, maxBytes: number): Promise<JsonResult> {
  const declared = Number(req.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, status: 413, error: 'body too large' };
  }
  if (!req.body) return { ok: false, status: 400, error: 'invalid json' };
  try {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413, error: 'body too large' };
      }
      chunks.push(value);
    }
    return { ok: true, value: JSON.parse(Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8')) };
  } catch {
    return { ok: false, status: 400, error: 'invalid json' };
  }
}

function tooMany(retryInSec: number): NextResponse {
  return NextResponse.json(
    { error: 'too many requests' },
    { status: 429, headers: { 'Retry-After': String(retryInSec) } },
  );
}

export async function POST(req: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!sameOrigin(req)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  if (!isJson(req)) return NextResponse.json({ error: 'unsupported media type' }, { status: 415 });
  const rl = await rateLimitDb(`log-set:${user.id}`, 400, 5 * 60);
  if (!rl.ok) return tooMany(rl.retryInSec);

  const parsedBody = await readJson(req, MAX_BODY_BYTES);
  if (!parsedBody.ok) return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status });
  if (typeof parsedBody.value !== 'object' || parsedBody.value === null) {
    return NextResponse.json({ error: 'invalid body' }, { status: 400 });
  }
  const body = parsedBody.value as SetBody;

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
  if (
    sessionId.length > 100 || prescriptionId.length > 100 ||
    sessionExerciseId.length > 100 || exerciseId.length > 100
  ) {
    return NextResponse.json({ error: 'invalid ids' }, { status: 400 });
  }
  if (prescriptionId && sessionExerciseId) {
    return NextResponse.json({ error: 'ambiguous set target' }, { status: 400 });
  }
  if (!Number.isInteger(setIndex) || setIndex < 0 || setIndex > 50 ||
      !Number.isFinite(weightKg) || weightKg < 0 || weightKg > 1000 ||
      !Number.isInteger(reps) || reps < 1 || reps > 100 ||
      !Number.isInteger(rir) || rir < 0 || rir > 5) {
    return NextResponse.json({ error: 'invalid set values' }, { status: 400 });
  }

  const outcome = await withTx<LogFailure | LogSuccess>(async (client) => {
    const sessionResult = await client.query<{ id: string; status: string; day_id: string | null }>(
      'SELECT id, status, day_id FROM workout_sessions WHERE id = $1 AND athlete_id = $2 FOR UPDATE',
      [sessionId, user.id],
    );
    const session = sessionResult.rows[0];
    if (!session) return { error: 'not found', status: 404 };
    if (session.status !== 'in_progress') return { error: 'session not open', status: 400 };

    if (session.day_id) {
      if (!prescriptionId) return { error: 'prescription required', status: 400 };
      const rx = await client.query<{ id: string; sets: number }>(
        'SELECT id, sets FROM prescriptions WHERE id = $1 AND day_id = $2 AND exercise_id = $3',
        [prescriptionId, session.day_id, exerciseId],
      );
      if (!rx.rows[0]) return { error: 'prescription mismatch', status: 400 };
      if (setIndex >= rx.rows[0].sets) return { error: 'set index out of range', status: 400 };
    } else {
      if (!sessionExerciseId) return { error: 'exercise required', status: 400 };
      const se = await client.query<{ id: string; exercise_id: string }>(
        'SELECT id, exercise_id FROM session_exercises WHERE id = $1 AND session_id = $2',
        [sessionExerciseId, sessionId],
      );
      const exercise = se.rows[0];
      if (!exercise || exercise.exercise_id !== exerciseId) {
        return { error: 'exercise mismatch', status: 400 };
      }
    }

    const best = await client.query<{ best: number | null }>(
      `SELECT MAX(sl.weight_kg * (1 + sl.reps / 30.0))::float8 AS best
       FROM set_logs sl
       JOIN workout_sessions s ON s.id = sl.session_id
       WHERE s.athlete_id = $1 AND sl.exercise_id = $2 AND sl.completed
         AND sl.session_id <> $3`,
      [user.id, exerciseId, sessionId],
    );

    const id = uid('log');
    const saved = session.day_id
      ? await client.query<{ id: string }>(
          `INSERT INTO set_logs (id,session_id,prescription_id,exercise_id,set_index,weight_kg,reps,rir,completed,logged_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,now())
           ON CONFLICT (session_id, prescription_id, set_index)
           DO UPDATE SET weight_kg = EXCLUDED.weight_kg, reps = EXCLUDED.reps, rir = EXCLUDED.rir,
             completed = true, logged_at = now()
           RETURNING id`,
          [id, sessionId, prescriptionId, exerciseId, setIndex, weightKg, reps, rir],
        )
      : await client.query<{ id: string }>(
          `INSERT INTO set_logs (id,session_id,session_exercise_id,exercise_id,set_index,weight_kg,reps,rir,completed,logged_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,now())
           ON CONFLICT (session_id, session_exercise_id, set_index)
           DO UPDATE SET weight_kg = EXCLUDED.weight_kg, reps = EXCLUDED.reps, rir = EXCLUDED.rir,
             completed = true, logged_at = now()
           RETURNING id`,
          [id, sessionId, sessionExerciseId, exerciseId, setIndex, weightKg, reps, rir],
        );

    const estimated = epley(weightKg, reps);
    const priorBest = best.rows[0]?.best ?? null;
    const pr = estimated > 0 && priorBest !== null && estimated > priorBest;
    return { savedId: saved.rows[0]?.id ?? id, e1rm: estimated, pr };
  });

  if ('error' in outcome) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }
  return NextResponse.json({ ok: true, logId: outcome.savedId, e1rm: outcome.e1rm, pr: outcome.pr });
}

export async function DELETE(req: Request) {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  if (!sameOrigin(req)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  if (!isJson(req)) return NextResponse.json({ error: 'unsupported media type' }, { status: 415 });
  const rl = await rateLimitDb(`log-set:${user.id}`, 400, 5 * 60);
  if (!rl.ok) return tooMany(rl.retryInSec);

  const parsedBody = await readJson(req, MAX_BODY_BYTES);
  if (!parsedBody.ok) return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status });
  if (typeof parsedBody.value !== 'object' || parsedBody.value === null) {
    return NextResponse.json({ error: 'invalid body' }, { status: 400 });
  }
  const logId = typeof (parsedBody.value as { logId?: unknown }).logId === 'string'
    ? (parsedBody.value as { logId: string }).logId
    : '';
  if (!logId || logId.length > 100) return NextResponse.json({ error: 'missing logId' }, { status: 400 });

  const outcome = await withTx<LogFailure | { ok: true }>(async (client) => {
    const row = await client.query<{ id: string; status: string }>(
      `SELECT sl.id, s.status FROM set_logs sl
       JOIN workout_sessions s ON s.id = sl.session_id
       WHERE sl.id = $1 AND s.athlete_id = $2
       FOR UPDATE OF s`,
      [logId, user.id],
    );
    const found = row.rows[0];
    if (!found) return { error: 'not found', status: 404 };
    if (found.status !== 'in_progress') return { error: 'session not open', status: 400 };
    await client.query('DELETE FROM set_logs WHERE id = $1', [logId]);
    return { ok: true };
  });

  if ('error' in outcome) {
    return NextResponse.json({ error: outcome.error }, { status: outcome.status });
  }
  return NextResponse.json({ ok: true });
}
