import { query, queryOne, withTx, uid, inviteCode, todayDate } from './db';
import { computeProgression } from './engine/progression';

type Ex = { name: string; primary: string[]; secondary: string[]; equipment: string };

const BUILTIN: Ex[] = [
  { name: 'Barbell Back Squat', primary: ['quads', 'glutes'], secondary: ['hamstrings', 'abs'], equipment: 'barbell' },
  { name: 'Romanian Deadlift', primary: ['hamstrings', 'glutes'], secondary: ['back'], equipment: 'barbell' },
  { name: 'Leg Press', primary: ['quads', 'glutes'], secondary: ['hamstrings'], equipment: 'machine' },
  { name: 'Leg Curl', primary: ['hamstrings'], secondary: [], equipment: 'machine' },
  { name: 'Leg Extension', primary: ['quads'], secondary: [], equipment: 'machine' },
  { name: 'Standing Calf Raise', primary: ['calves'], secondary: [], equipment: 'machine' },
  { name: 'Barbell Bench Press', primary: ['chest'], secondary: ['triceps', 'front_delts'], equipment: 'barbell' },
  { name: 'Incline Dumbbell Press', primary: ['chest'], secondary: ['triceps', 'front_delts'], equipment: 'dumbbell' },
  { name: 'Cable Fly', primary: ['chest'], secondary: [], equipment: 'cable' },
  { name: 'Overhead Press', primary: ['front_delts'], secondary: ['triceps', 'side_delts'], equipment: 'barbell' },
  { name: 'Lateral Raise', primary: ['side_delts'], secondary: [], equipment: 'dumbbell' },
  { name: 'Rear Delt Fly', primary: ['rear_delts'], secondary: [], equipment: 'dumbbell' },
  { name: 'Pull-Up', primary: ['back'], secondary: ['biceps', 'rear_delts'], equipment: 'bodyweight' },
  { name: 'Barbell Row', primary: ['back'], secondary: ['biceps', 'rear_delts'], equipment: 'barbell' },
  { name: 'Lat Pulldown', primary: ['back'], secondary: ['biceps'], equipment: 'cable' },
  { name: 'Seated Cable Row', primary: ['back'], secondary: ['biceps', 'rear_delts'], equipment: 'cable' },
  { name: 'Barbell Curl', primary: ['biceps'], secondary: ['forearms'], equipment: 'barbell' },
  { name: 'Dumbbell Curl', primary: ['biceps'], secondary: ['forearms'], equipment: 'dumbbell' },
  { name: 'Triceps Pushdown', primary: ['triceps'], secondary: [], equipment: 'cable' },
  { name: 'Overhead Triceps Extension', primary: ['triceps'], secondary: [], equipment: 'dumbbell' },
  { name: 'Hip Thrust', primary: ['glutes'], secondary: ['hamstrings'], equipment: 'barbell' },
  { name: 'Cable Crunch', primary: ['abs'], secondary: [], equipment: 'cable' },
];

export type ExerciseRow = {
  id: string;
  name: string;
  primary: string[];
  secondary: string[];
  equipment: string;
};

export async function ensureBuiltinExercises(): Promise<void> {
  const row = await queryOne<{ c: number }>('SELECT COUNT(*)::int AS c FROM exercises WHERE is_builtin');
  if ((row?.c ?? 0) >= BUILTIN.length) return;
  await withTx(async (client) => {
    for (const ex of BUILTIN) {
      await client.query(
        `INSERT INTO exercises (id,workspace_id,name,primary_muscles,secondary_muscles,equipment,is_builtin)
         VALUES ($1,NULL,$2,$3,$4,$5,true)
         ON CONFLICT DO NOTHING`,
        [uid('ex'), ex.name, JSON.stringify(ex.primary), JSON.stringify(ex.secondary), ex.equipment],
      );
    }
  });
}

export async function getBuiltinExercises(): Promise<ExerciseRow[]> {
  const rows = await query<{
    id: string; name: string; primary_muscles: string[]; secondary_muscles: string[]; equipment: string;
  }>('SELECT id,name,primary_muscles,secondary_muscles,equipment FROM exercises WHERE is_builtin ORDER BY name');
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    primary: r.primary_muscles,
    secondary: r.secondary_muscles,
    equipment: r.equipment,
  }));
}

function addDays(date: string, days: number): string {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

type SeedRx = {
  id: string;
  dayId: string;
  exerciseId: string;
  orderIndex: number;
  sets: number;
  repMin: number;
  repMax: number;
  rirByWeek: number[];
  loadKg: number;
  stepKg: number;
};

const SEED_WEEK_OFFSETS = [
  [1, 3, 5],
  [8, 10, 12],
  [15, 17, 19],
];

const SEED_NOTES: Record<string, string> = {
  '1-0': 'First session back in a written block. Kept RIR honest.',
  '2-2': 'Low sleep. Squats still moved; left a rep in the tank.',
  '3-0': 'Bench felt heavy in warm-ups, hit every rep anyway.',
  '3-2': 'Last set of squats was a grinder. Filed it.',
};

export async function seedDemoWorkspace(userId: string, userName: string): Promise<string> {
  const wsId = uid('ws');
  const mesoId = uid('meso');
  const startDate = addDays(todayDate(), -21);
  const exercises = await getBuiltinExercises();
  const byName = (n: string) => {
    const found = exercises.find((e) => e.name === n);
    if (!found) throw new Error(`missing builtin exercise: ${n}`);
    return found.id;
  };

  const days: Array<{ name: string; lifts: Array<[string, number, number, number, number[], number, number, number]> }> = [
    { name: 'Push', lifts: [
      ['Barbell Bench Press', 4, 6, 10, [3, 2, 1, 0], 60, 2.5, 150],
      ['Incline Dumbbell Press', 3, 8, 12, [3, 2, 1, 0], 24, 2, 120],
      ['Overhead Press', 3, 6, 10, [3, 2, 1, 0], 35, 2.5, 150],
      ['Lateral Raise', 3, 10, 15, [2, 2, 1, 0], 10, 1, 90],
      ['Triceps Pushdown', 3, 10, 15, [2, 2, 1, 0], 25, 2.5, 90],
    ] },
    { name: 'Pull', lifts: [
      ['Barbell Row', 4, 6, 10, [3, 2, 1, 0], 60, 2.5, 150],
      ['Lat Pulldown', 3, 8, 12, [3, 2, 1, 0], 50, 2.5, 120],
      ['Seated Cable Row', 3, 8, 12, [3, 2, 1, 0], 45, 2.5, 120],
      ['Rear Delt Fly', 3, 12, 15, [2, 2, 1, 0], 8, 1, 90],
      ['Barbell Curl', 3, 8, 12, [2, 2, 1, 0], 25, 2.5, 90],
    ] },
    { name: 'Legs', lifts: [
      ['Barbell Back Squat', 4, 5, 8, [3, 2, 1, 0], 80, 5, 180],
      ['Romanian Deadlift', 3, 6, 10, [3, 2, 1, 0], 70, 5, 150],
      ['Leg Press', 3, 10, 15, [2, 2, 1, 0], 120, 10, 150],
      ['Leg Curl', 3, 10, 15, [2, 1, 1, 0], 35, 5, 90],
      ['Standing Calf Raise', 4, 8, 12, [2, 2, 1, 0], 50, 5, 90],
    ] },
  ];

  await withTx(async (client) => {
    await client.query('INSERT INTO workspaces (id,name,owner_id,invite_code) VALUES ($1,$2,$3,$4)', [
      wsId, `${userName}'s Training`, userId, inviteCode(),
    ]);
    await client.query('INSERT INTO memberships (id,workspace_id,user_id,role) VALUES ($1,$2,$3,$4)', [
      uid('mem'), wsId, userId, 'coach',
    ]);
    await client.query(
      'INSERT INTO mesocycles (id,workspace_id,name,weeks,goal,created_by) VALUES ($1,$2,$3,$4,$5,$6)',
      [mesoId, wsId, 'Hypertrophy Block A', 5, 'hypertrophy', userId],
    );
    const dayIds: string[] = [];
    const seedRxs: SeedRx[] = [];
    for (let di = 0; di < days.length; di++) {
      const d = days[di]!;
      const dayId = uid('day');
      dayIds.push(dayId);
      await client.query('INSERT INTO days (id,mesocycle_id,name,order_index) VALUES ($1,$2,$3,$4)', [
        dayId, mesoId, d.name, di,
      ]);
      for (let li = 0; li < d.lifts.length; li++) {
        const l = d.lifts[li]!;
        const rxId = uid('rx');
        const exerciseId = byName(l[0]);
        await client.query(
          `INSERT INTO prescriptions
             (id,day_id,exercise_id,order_index,sets,rep_min,rep_max,rir_by_week,load_kg,step_kg,rest_sec)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [rxId, dayId, exerciseId, li, l[1], l[2], l[3], JSON.stringify(l[4]), l[5], l[6], l[7]],
        );
        seedRxs.push({
          id: rxId, dayId, exerciseId, orderIndex: li,
          sets: l[1], repMin: l[2], repMax: l[3], rirByWeek: l[4],
          loadKg: l[5], stepKg: l[6],
        });
      }
    }

    const assignmentId = uid('asgn');
    await client.query(
      'INSERT INTO assignments (id,mesocycle_id,athlete_id,start_date,active) VALUES ($1,$2,$3,$4,true)',
      [assignmentId, mesoId, userId, startDate],
    );

    // Three weeks of completed history so new ledgers open with real trends.
    const loads = new Map(seedRxs.map((r) => [r.id, r.loadKg]));
    const sessionRows: Array<{
      id: string; week: number; dayId: string; date: string; note: string | null;
    }> = [];
    const logRows: Array<{
      id: string; sessionId: string; rxId: string; exerciseId: string;
      setIndex: number; weightKg: number; reps: number; rir: number;
    }> = [];
    let prevSets = new Map<string, Array<{ weightKg: number; reps: number; rir: number; completed: boolean }>>();

    for (let wi = 0; wi < SEED_WEEK_OFFSETS.length; wi++) {
      const week = wi + 1;
      const weekSets = new Map<string, Array<{ weightKg: number; reps: number; rir: number; completed: boolean }>>();
      for (let di = 0; di < dayIds.length; di++) {
        const date = addDays(startDate, SEED_WEEK_OFFSETS[wi]![di]!);
        const sessionId = uid('ses');
        const dayRxs = seedRxs.filter((r) => r.dayId === dayIds[di]);
        sessionRows.push({
          id: sessionId, week, dayId: dayIds[di]!, date,
          note: SEED_NOTES[`${week}-${di}`] ?? null,
        });
        for (const rx of dayRxs) {
          const load = loads.get(rx.id)!;
          const targetRir = rx.rirByWeek[Math.min(week - 1, rx.rirByWeek.length - 1)] ?? 2;
          const sets: Array<{ weightKg: number; reps: number; rir: number; completed: boolean }> = [];
          for (let i = 0; i < rx.sets; i++) {
            const isMain = rx.orderIndex < 2;
            const h = (week * 13 + di * 7 + rx.orderIndex * 5 + i * 3) % 11;
            const reps = isMain ? rx.repMax : h === 0 ? rx.repMax - 1 : rx.repMax;
            const rir = targetRir + (!isMain && h === 1 ? 1 : 0);
            sets.push({ weightKg: load, reps, rir, completed: true });
            logRows.push({
              id: uid('log'), sessionId, rxId: rx.id, exerciseId: rx.exerciseId,
              setIndex: i, weightKg: load, reps, rir,
            });
          }
          weekSets.set(rx.id, sets);
          const decision = computeProgression({
            prescription: {
              repMin: rx.repMin, repMax: rx.repMax, rirByWeek: rx.rirByWeek,
              loadKg: load, stepKg: rx.stepKg,
            },
            week,
            sets,
            previousSets: prevSets.get(rx.id),
          });
          loads.set(rx.id, decision.nextLoadKg);
        }
      }
      prevSets = weekSets;
    }

    const sessionParams: unknown[] = [];
    const sessionTuples = sessionRows.map((s, i) => {
      const b = i * 11;
      sessionParams.push(
        s.id, assignmentId, userId, mesoId, s.week, s.dayId, s.date, 'done', s.note,
        `${s.date}T18:30:00Z`, `${s.date}T19:45:00Z`,
      );
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10},$${b + 11})`;
    });
    await client.query(
      `INSERT INTO workout_sessions
         (id,assignment_id,athlete_id,mesocycle_id,week,day_id,date,status,note,started_at,finished_at)
       VALUES ${sessionTuples.join(',')}`,
      sessionParams,
    );

    const logParams: unknown[] = [];
    const logTuples = logRows.map((l, i) => {
      const b = i * 10;
      const date = sessionRows.find((s) => s.id === l.sessionId)!.date;
      logParams.push(
        l.id, l.sessionId, l.rxId, l.exerciseId, l.setIndex, l.weightKg, l.reps, l.rir, true,
        `${date}T19:05:00Z`,
      );
      return `($${b + 1},$${b + 2},$${b + 3},$${b + 4},$${b + 5},$${b + 6},$${b + 7},$${b + 8},$${b + 9},$${b + 10})`;
    });
    await client.query(
      `INSERT INTO set_logs
         (id,session_id,prescription_id,exercise_id,set_index,weight_kg,reps,rir,completed,logged_at)
       VALUES ${logTuples.join(',')}`,
      logParams,
    );

    const loadParams: unknown[] = [];
    const loadTuples = [...loads.entries()].map(([id, load], i) => {
      loadParams.push(id, load);
      return `($${i * 2 + 1},$${i * 2 + 2})`;
    });
    await client.query(
      `UPDATE prescriptions p SET load_kg = v.load::double precision
       FROM (VALUES ${loadTuples.join(',')}) AS v(id, load)
       WHERE p.id = v.id`,
      loadParams,
    );
  });

  return wsId;
}
