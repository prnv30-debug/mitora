import type { PoolClient } from 'pg';
import { query, queryOne, withTx, uid, inviteCode } from './db';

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

declare global {
  var __mitoraBuiltinsReady: Promise<void> | undefined;
}

// Built-in exercises never change after seeding, so check once per server
// process instead of on every request.
export function ensureBuiltinExercises(): Promise<void> {
  if (!globalThis.__mitoraBuiltinsReady) {
    globalThis.__mitoraBuiltinsReady = (async () => {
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
    })().catch((err) => {
      globalThis.__mitoraBuiltinsReady = undefined;
      throw err;
    });
  }
  return globalThis.__mitoraBuiltinsReady;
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

export async function createPersonalWorkspace(
  client: PoolClient,
  userId: string,
  userName: string,
): Promise<string> {
  const wsId = uid('ws');
  await client.query('INSERT INTO workspaces (id,name,owner_id,invite_code) VALUES ($1,$2,$3,$4)', [
    wsId, `${userName}'s Training`, userId, inviteCode(),
  ]);
  await client.query('INSERT INTO memberships (id,workspace_id,user_id,role) VALUES ($1,$2,$3,$4)', [
    uid('mem'), wsId, userId, 'coach',
  ]);
  return wsId;
}
