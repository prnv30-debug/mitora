import type { PoolClient } from 'pg';
import { query, queryOne, withTx, uid, inviteCode, todayDate } from './db';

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

type StarterLift = [string, number, number, number, number[], number, number, number];

const STARTER_DAYS: Array<{ name: string; lifts: StarterLift[] }> = [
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

export async function createStarterWorkspace(
  client: PoolClient,
  userId: string,
  userName: string,
): Promise<string> {
  const wsId = uid('ws');
  const mesoId = uid('meso');
  const startDate = todayDate();
  const exerciseRows = await client.query<{ id: string; name: string }>(
    'SELECT id, name FROM exercises WHERE is_builtin',
  );
  const byName = (n: string) => {
    const found = exerciseRows.rows.find((e) => e.name === n);
    if (!found) throw new Error(`missing builtin exercise: ${n}`);
    return found.id;
  };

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

  for (let di = 0; di < STARTER_DAYS.length; di++) {
    const day = STARTER_DAYS[di]!;
    const dayId = uid('day');
    await client.query('INSERT INTO days (id,mesocycle_id,name,order_index) VALUES ($1,$2,$3,$4)', [
      dayId, mesoId, day.name, di,
    ]);
    for (let li = 0; li < day.lifts.length; li++) {
      const lift = day.lifts[li]!;
      await client.query(
        `INSERT INTO prescriptions
           (id,day_id,exercise_id,order_index,sets,rep_min,rep_max,rir_by_week,load_kg,step_kg,rest_sec)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [uid('rx'), dayId, byName(lift[0]), li, lift[1], lift[2], lift[3], JSON.stringify(lift[4]), lift[5], lift[6], lift[7]],
      );
    }
  }

  await client.query(
    'INSERT INTO assignments (id,mesocycle_id,athlete_id,start_date,active) VALUES ($1,$2,$3,$4,true)',
    [uid('asgn'), mesoId, userId, startDate],
  );

  return wsId;
}
