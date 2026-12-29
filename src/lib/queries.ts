import { cache } from 'react';
import { query, queryOne, todayDate } from './db';
import type { Muscle } from './engine/types';
import { getBuiltinExercises } from './seed';

export type WorkspaceRow = { id: string; name: string; role: string; invite_code: string };

// Shared by the page and AppShell, so cache it for the current request.
export const getWorkspacesForUser = cache(async (userId: string): Promise<WorkspaceRow[]> => {
  return query<WorkspaceRow>(
    `SELECT w.id, w.name, w.invite_code, m.role
     FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
     WHERE m.user_id = $1
     ORDER BY (w.owner_id = $1) DESC, (m.role = 'coach') DESC, m.joined_at DESC, w.id`,
    [userId],
  );
});

export async function getWorkspaceForUser(userId: string, workspaceId: string): Promise<WorkspaceRow | null> {
  return queryOne<WorkspaceRow>(
    `SELECT w.id, w.name, w.invite_code, m.role
     FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
     WHERE m.user_id = $1 AND w.id = $2`,
    [userId, workspaceId],
  );
}

export async function getExercises() {
  return getBuiltinExercises();
}

export async function getSharedCoachWorkspace(
  viewerId: string,
  athleteId: string,
  workspaceId = '',
): Promise<WorkspaceRow | null> {
  return queryOne<WorkspaceRow>(
    `SELECT w.id, w.name, w.invite_code, viewer.role
     FROM memberships viewer
     JOIN workspaces w ON w.id = viewer.workspace_id
     JOIN memberships athlete ON athlete.workspace_id = w.id AND athlete.user_id = $2
     WHERE viewer.user_id = $1 AND viewer.role = 'coach'
       AND ($3 = '' OR w.id = $3)
     ORDER BY (athlete.role = 'coach') DESC, w.id
     LIMIT 1`,
    [viewerId, athleteId, workspaceId],
  );
}

export type MemberRow = { id: string; name: string; email: string; role: string; joined_at: string };

export async function getWorkspaceMembers(workspaceId: string): Promise<MemberRow[]> {
  return query<MemberRow>(
    `SELECT u.id, u.name, u.email, m.role, m.joined_at
     FROM memberships m JOIN users u ON u.id = m.user_id
     WHERE m.workspace_id = $1 ORDER BY m.role, u.name`,
    [workspaceId],
  );
}

export type MesoRow = {
  id: string; name: string; weeks: number; goal: string; created_at: string;
  workspace_id: string; day_count: number; assignment_count: number;
};

export async function getMesocycles(workspaceId: string): Promise<MesoRow[]> {
  return query<MesoRow>(
    `SELECT m.*,
       (SELECT COUNT(*)::int FROM days d WHERE d.mesocycle_id = m.id) AS day_count,
       (SELECT COUNT(*)::int FROM assignments a WHERE a.mesocycle_id = m.id AND a.active) AS assignment_count
     FROM mesocycles m WHERE m.workspace_id = $1 ORDER BY m.created_at DESC`,
    [workspaceId],
  );
}

export async function getMesocycle(id: string): Promise<MesoRow | null> {
  return queryOne<MesoRow>(
    `SELECT m.*,
       (SELECT COUNT(*)::int FROM days d WHERE d.mesocycle_id = m.id) AS day_count,
       (SELECT COUNT(*)::int FROM assignments a WHERE a.mesocycle_id = m.id AND a.active) AS assignment_count
     FROM mesocycles m WHERE m.id = $1`,
    [id],
  );
}

export type MesocycleUsage = { assignments: number; sessions: number };

export async function getMesocycleUsage(mesocycleId: string): Promise<MesocycleUsage> {
  const row = await queryOne<{ assignments: number; sessions: number }>(
    `SELECT
       (SELECT COUNT(*)::int FROM assignments WHERE mesocycle_id = $1) AS assignments,
       (SELECT COUNT(*)::int FROM workout_sessions
        WHERE mesocycle_id = $1
           OR day_id IN (SELECT id FROM days WHERE mesocycle_id = $1)) AS sessions`,
    [mesocycleId],
  );
  return { assignments: row?.assignments ?? 0, sessions: row?.sessions ?? 0 };
}

export type DayRow = { id: string; mesocycle_id: string; name: string; order_index: number };

export async function getDays(mesocycleId: string): Promise<DayRow[]> {
  return query<DayRow>('SELECT * FROM days WHERE mesocycle_id = $1 ORDER BY order_index', [mesocycleId]);
}

export type RxRow = {
  id: string; day_id: string; exercise_id: string; order_index: number;
  sets: number; rep_min: number; rep_max: number; rir_by_week: number[];
  load_kg: number; step_kg: number; rest_sec: number; notes: string | null;
  exercise_name: string; primary_muscles: string[]; secondary_muscles: string[];
};

export async function getPrescriptionsForMeso(mesocycleId: string): Promise<RxRow[]> {
  return query<RxRow>(
    `SELECT p.*, e.name AS exercise_name, e.primary_muscles, e.secondary_muscles
     FROM prescriptions p
     JOIN days d ON d.id = p.day_id
     JOIN exercises e ON e.id = p.exercise_id
     WHERE d.mesocycle_id = $1
     ORDER BY d.order_index, p.order_index`,
    [mesocycleId],
  );
}

export async function getPrescriptionsForDay(
  dayId: string,
  assignmentId?: string | null,
): Promise<RxRow[]> {
  return query<RxRow>(
    `SELECT p.id, p.day_id, p.exercise_id, p.order_index, p.sets, p.rep_min, p.rep_max,
            p.rir_by_week, COALESCE(pl.load_kg, p.load_kg) AS load_kg, p.step_kg, p.rest_sec,
            p.notes, e.name AS exercise_name, e.primary_muscles, e.secondary_muscles
     FROM prescriptions p
     JOIN exercises e ON e.id = p.exercise_id
     LEFT JOIN prescription_loads pl
       ON pl.prescription_id = p.id AND pl.assignment_id = $2
     WHERE p.day_id = $1 ORDER BY p.order_index`,
    [dayId, assignmentId ?? ''],
  );
}

export type AssignmentRow = {
  id: string; mesocycle_id: string; athlete_id: string; start_date: string; active: boolean;
  mesocycle_name: string; weeks: number; athlete_name: string; athlete_email: string;
};

export async function getActiveAssignmentForUser(userId: string): Promise<AssignmentRow | null> {
  return queryOne<AssignmentRow>(
    `SELECT a.*, m.name AS mesocycle_name, m.weeks, u.name AS athlete_name, u.email AS athlete_email
     FROM assignments a
     JOIN mesocycles m ON m.id = a.mesocycle_id
     JOIN users u ON u.id = a.athlete_id
     WHERE a.athlete_id = $1 AND a.active
     ORDER BY a.created_at DESC LIMIT 1`,
    [userId],
  );
}

export async function getAssignmentsForWorkspace(workspaceId: string): Promise<AssignmentRow[]> {
  return query<AssignmentRow>(
    `SELECT a.*, m.name AS mesocycle_name, m.weeks, u.name AS athlete_name, u.email AS athlete_email
     FROM assignments a
     JOIN mesocycles m ON m.id = a.mesocycle_id
     JOIN users u ON u.id = a.athlete_id
     WHERE m.workspace_id = $1 ORDER BY a.active DESC, a.created_at DESC`,
    [workspaceId],
  );
}

export async function getAssignmentsForMesocycle(mesocycleId: string): Promise<AssignmentRow[]> {
  return query<AssignmentRow>(
    `SELECT a.*, m.name AS mesocycle_name, m.weeks, u.name AS athlete_name, u.email AS athlete_email
     FROM assignments a
     JOIN mesocycles m ON m.id = a.mesocycle_id
     JOIN users u ON u.id = a.athlete_id
     WHERE a.mesocycle_id = $1 ORDER BY a.active DESC, a.created_at DESC`,
    [mesocycleId],
  );
}

export async function getAssignmentsForAthleteInWorkspace(
  athleteId: string,
  workspaceId: string,
): Promise<AssignmentRow[]> {
  return query<AssignmentRow>(
    `SELECT a.*, m.name AS mesocycle_name, m.weeks, u.name AS athlete_name, u.email AS athlete_email
     FROM assignments a
     JOIN mesocycles m ON m.id = a.mesocycle_id
     JOIN users u ON u.id = a.athlete_id
     WHERE a.athlete_id = $1 AND m.workspace_id = $2
     ORDER BY a.active DESC, a.created_at DESC`,
    [athleteId, workspaceId],
  );
}

export type SessionRow = {
  id: string; assignment_id: string | null; athlete_id: string; mesocycle_id: string | null;
  week: number | null; day_id: string | null; date: string; status: string; note: string | null;
  started_at: string | null; finished_at: string | null;
  day_name: string; mesocycle_name: string; total_weeks: number | null;
  exercise_count?: number; set_count?: number; volume?: number;
};

// One aggregate scan per session instead of three correlated subqueries.
const sessionSelect = `SELECT s.*,
  COALESCE(d.name, 'Workout') AS day_name,
  COALESCE(m.name, 'Quick workout') AS mesocycle_name,
  m.weeks AS total_weeks,
  agg.exercise_count, agg.set_count, agg.volume
  FROM workout_sessions s
  LEFT JOIN days d ON d.id = s.day_id
  LEFT JOIN mesocycles m ON m.id = s.mesocycle_id
  LEFT JOIN LATERAL (
    SELECT COUNT(DISTINCT sl.exercise_id)::int AS exercise_count,
           COUNT(*)::int AS set_count,
           COALESCE(SUM(sl.weight_kg * sl.reps), 0)::float8 AS volume
    FROM set_logs sl
    WHERE sl.session_id = s.id AND sl.completed
  ) agg ON true`;

export async function getSession(id: string): Promise<SessionRow | null> {
  return queryOne<SessionRow>(`${sessionSelect} WHERE s.id = $1`, [id]);
}

export async function getAssignmentCompletion(
  assignmentId: string,
  week: number,
): Promise<{ doneTotal: number; doneThisWeek: number }> {
  const row = await queryOne<{ done_total: number; done_this_week: number }>(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'done')::int AS done_total,
       COUNT(*) FILTER (WHERE status = 'done' AND week = $2)::int AS done_this_week
     FROM workout_sessions WHERE assignment_id = $1`,
    [assignmentId, week],
  );
  return { doneTotal: row?.done_total ?? 0, doneThisWeek: row?.done_this_week ?? 0 };
}

export async function getRecentSessions(userId: string, limit = 20): Promise<SessionRow[]> {
  return query<SessionRow>(
    `${sessionSelect}
     WHERE s.athlete_id = $1
     ORDER BY s.date DESC, s.started_at DESC NULLS LAST
     LIMIT $2`,
    [userId, limit],
  );
}

export type CoachSessionRow = {
  id: string; date: string; status: string; day_name: string; mesocycle_name: string;
};

export async function getWorkspaceSessionsForAthlete(
  athleteId: string,
  workspaceId: string,
  limit = 8,
): Promise<CoachSessionRow[]> {
  return query<CoachSessionRow>(
    `SELECT s.id, s.date, s.status, COALESCE(d.name, 'Workout') AS day_name, m.name AS mesocycle_name
     FROM workout_sessions s
     JOIN assignments a ON a.id = s.assignment_id
     JOIN mesocycles m ON m.id = a.mesocycle_id
     LEFT JOIN days d ON d.id = s.day_id
     WHERE s.athlete_id = $1 AND m.workspace_id = $2
     ORDER BY s.date DESC, s.started_at DESC NULLS LAST, s.id DESC
     LIMIT $3`,
    [athleteId, workspaceId, limit],
  );
}

export type SetLogRow = {
  id: string; session_id: string; prescription_id: string | null; session_exercise_id: string | null;
  exercise_id: string; set_index: number; weight_kg: number; reps: number; rir: number;
  completed: boolean; pain: string; logged_at: string;
};

export async function getSetLogsForSession(sessionId: string): Promise<SetLogRow[]> {
  return query<SetLogRow>(
    `SELECT * FROM set_logs WHERE session_id = $1
     ORDER BY COALESCE(session_exercise_id, prescription_id), set_index`,
    [sessionId],
  );
}

export type SessionExerciseRow = {
  id: string; session_id: string; exercise_id: string; order_index: number;
  exercise_name: string; primary_muscles: string[]; secondary_muscles: string[]; equipment: string;
};

export async function getSessionExercises(sessionId: string): Promise<SessionExerciseRow[]> {
  return query<SessionExerciseRow>(
    `SELECT se.id, se.session_id, se.exercise_id, se.order_index,
            e.name AS exercise_name, e.primary_muscles, e.secondary_muscles, e.equipment
     FROM session_exercises se
     JOIN exercises e ON e.id = se.exercise_id
     WHERE se.session_id = $1
     ORDER BY se.order_index, se.id`,
    [sessionId],
  );
}

// Latest completed sets for many exercises in one query, keyed by exercise id.
export async function getLastDoneSetsForExercises(
  athleteId: string,
  exerciseIds: string[],
  excludeSessionId: string,
): Promise<Map<string, SetLogRow[]>> {
  const out = new Map<string, SetLogRow[]>();
  if (exerciseIds.length === 0) return out;
  const rows = await query<SetLogRow>(
    `WITH latest AS (
       SELECT DISTINCT ON (sl2.exercise_id) sl2.exercise_id, s2.id AS session_id
       FROM set_logs sl2
       JOIN workout_sessions s2 ON s2.id = sl2.session_id
       WHERE s2.athlete_id = $1 AND s2.status = 'done' AND s2.id <> $3
         AND sl2.exercise_id = ANY($2::text[])
       ORDER BY sl2.exercise_id, s2.date DESC, s2.finished_at DESC NULLS LAST, s2.id DESC
     )
     SELECT sl.* FROM set_logs sl
     JOIN latest l ON l.session_id = sl.session_id AND l.exercise_id = sl.exercise_id
     ORDER BY sl.exercise_id, sl.set_index`,
    [athleteId, exerciseIds, excludeSessionId],
  );
  for (const row of rows) {
    const list = out.get(row.exercise_id) ?? [];
    list.push(row);
    out.set(row.exercise_id, list);
  }
  return out;
}

export type TrackedExerciseRow = {
  id: string; name: string; primary_muscles: string[];
  set_count: number; last_date: string; best_e1rm: number;
};

export async function getTrackedExercises(athleteId: string): Promise<TrackedExerciseRow[]> {
  return query<TrackedExerciseRow>(
    `SELECT e.id, e.name, e.primary_muscles,
            COUNT(*)::int AS set_count,
            MAX(s.date) AS last_date,
            MAX(sl.weight_kg * (1 + sl.reps / 30.0))::float8 AS best_e1rm
     FROM set_logs sl
     JOIN workout_sessions s ON s.id = sl.session_id
     JOIN exercises e ON e.id = sl.exercise_id
     WHERE s.athlete_id = $1 AND s.date <= $2 AND sl.completed AND sl.reps > 0
     GROUP BY e.id, e.name, e.primary_muscles
     ORDER BY last_date DESC, set_count DESC, e.name`,
    [athleteId, todayDate()],
  );
}

export async function getSetLogsForPrescription(prescriptionId: string, athleteId: string, limit = 30): Promise<SetLogRow[]> {
  return query<SetLogRow>(
    `SELECT sl.* FROM set_logs sl
     JOIN workout_sessions s ON s.id = sl.session_id
     WHERE sl.prescription_id = $1 AND s.athlete_id = $2
     ORDER BY sl.logged_at DESC LIMIT $3`,
    [prescriptionId, athleteId, limit],
  );
}

// Latest completed sets for many prescriptions in one query, keyed by prescription id.
export async function getLastSessionSetsForPrescriptions(
  athleteId: string,
  prescriptionIds: string[],
  excludeSessionId = '',
): Promise<Map<string, SetLogRow[]>> {
  const out = new Map<string, SetLogRow[]>();
  if (prescriptionIds.length === 0) return out;
  const rows = await query<SetLogRow>(
    `WITH latest AS (
       SELECT DISTINCT ON (sl2.prescription_id) sl2.prescription_id, s2.id AS session_id
       FROM set_logs sl2
       JOIN workout_sessions s2 ON s2.id = sl2.session_id
       WHERE s2.athlete_id = $1 AND s2.status = 'done' AND s2.id <> $3
         AND sl2.prescription_id = ANY($2::text[])
       ORDER BY sl2.prescription_id, s2.date DESC, s2.finished_at DESC NULLS LAST, s2.id DESC
     )
     SELECT sl.* FROM set_logs sl
     JOIN latest l ON l.session_id = sl.session_id AND l.prescription_id = sl.prescription_id
     ORDER BY sl.prescription_id, sl.set_index`,
    [athleteId, prescriptionIds, excludeSessionId],
  );
  for (const row of rows) {
    const key = row.prescription_id ?? '';
    const list = out.get(key) ?? [];
    list.push(row);
    out.set(key, list);
  }
  return out;
}

export type MemberAdherence = { doneCount: number; thisWeek: number; lastDate: string | null };

// Adherence for every member of a workspace in one grouped query.
export async function getWorkspaceAdherence(workspaceId: string): Promise<Map<string, MemberAdherence>> {
  const since = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  const today = todayDate();
  const rows = await query<{ user_id: string; done_count: number; this_week: number; last_date: string | null }>(
    `SELECT m.user_id,
       COUNT(*) FILTER (WHERE s.status = 'done' AND s.date <= $2)::int AS done_count,
       COUNT(*) FILTER (WHERE s.status = 'done' AND s.date >= $3 AND s.date <= $2)::int AS this_week,
       MAX(s.date) FILTER (WHERE s.status = 'done' AND s.date <= $2) AS last_date
     FROM memberships m
     LEFT JOIN workout_sessions s ON s.athlete_id = m.user_id
     WHERE m.workspace_id = $1
     GROUP BY m.user_id`,
    [workspaceId, today, since],
  );
  return new Map(rows.map((r) => [r.user_id, {
    doneCount: r.done_count,
    thisWeek: r.this_week,
    lastDate: r.last_date,
  }]));
}

export type AdherenceSummary = {
  week: number; month: number; allTime: number; lastDate: string | null;
};

export async function getAthleteAdherenceSummary(athleteId: string): Promise<AdherenceSummary> {
  const today = todayDate();
  const weekAgo = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  const monthAgo = new Date(Date.now() - 27 * 86400000).toISOString().slice(0, 10);
  const row = await queryOne<{ week: number; month: number; all_time: number; last_date: string | null }>(
    `SELECT
       COALESCE(SUM(CASE WHEN status = 'done' AND date >= $2 AND date <= $4 THEN 1 ELSE 0 END), 0)::int AS week,
       COALESCE(SUM(CASE WHEN status = 'done' AND date >= $3 AND date <= $4 THEN 1 ELSE 0 END), 0)::int AS month,
       COALESCE(SUM(CASE WHEN status = 'done' AND date <= $4 THEN 1 ELSE 0 END), 0)::int AS all_time,
       MAX(CASE WHEN status = 'done' AND date <= $4 THEN date END) AS last_date
     FROM workout_sessions WHERE athlete_id = $1`,
    [athleteId, weekAgo, monthAgo, today],
  );
  return {
    week: row?.week ?? 0,
    month: row?.month ?? 0,
    allTime: row?.all_time ?? 0,
    lastDate: row?.last_date ?? null,
  };
}

export async function getWeeklyVolume(athleteId: string): Promise<{ muscle: Muscle; sets: number }[]> {
  const since = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  const rows = await query<{ primary_muscles: string[]; secondary_muscles: string[] }>(
    `SELECT e.primary_muscles, e.secondary_muscles
     FROM set_logs sl
     JOIN workout_sessions s ON s.id = sl.session_id
     JOIN exercises e ON e.id = sl.exercise_id
     WHERE s.athlete_id = $1 AND s.date >= $2 AND s.date <= $3
       AND sl.completed AND sl.rir <= 4`,
    [athleteId, since, todayDate()],
  );
  const map = new Map<string, number>();
  for (const r of rows) {
    for (const m of r.primary_muscles) map.set(m, (map.get(m) ?? 0) + 1);
    for (const m of r.secondary_muscles) map.set(m, (map.get(m) ?? 0) + 0.5);
  }
  return [...map.entries()]
    .map(([muscle, sets]) => ({ muscle: muscle as Muscle, sets: Math.round(sets * 10) / 10 }))
    .sort((a, b) => b.sets - a.sets);
}

export async function getE1RMHistory(
  athleteId: string,
  exerciseId: string,
  limit = 20,
): Promise<Array<{ date: string; e1rm: number }>> {
  return query<{ date: string; e1rm: number }>(
    `SELECT s.date, MAX(sl.weight_kg * (1 + sl.reps / 30.0))::float8 AS e1rm
     FROM set_logs sl
     JOIN workout_sessions s ON s.id = sl.session_id
     WHERE s.athlete_id = $1 AND sl.exercise_id = $2 AND s.date <= $3
       AND sl.completed AND sl.reps > 0
     GROUP BY s.date
     ORDER BY s.date DESC
     LIMIT $4`,
    [athleteId, exerciseId, todayDate(), limit],
  );
}

export async function getDashboardStats(userId: string) {
  const today = todayDate();
  const weekAgo = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
  const [stats, nextSession, inProgress] = await Promise.all([
    queryOne<{
      sessions_this_week: number; sessions_total: number; total_sets: number; total_volume: number;
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM workout_sessions
           WHERE athlete_id = $1 AND date >= $2 AND date <= $3 AND status = 'done') AS sessions_this_week,
         (SELECT COUNT(*)::int FROM workout_sessions
           WHERE athlete_id = $1 AND date <= $3 AND status = 'done') AS sessions_total,
         (SELECT COUNT(*)::int FROM set_logs sl JOIN workout_sessions s ON s.id = sl.session_id
           WHERE s.athlete_id = $1 AND s.date >= $2 AND s.date <= $3 AND sl.completed) AS total_sets,
         (SELECT COALESCE(SUM(sl.weight_kg * sl.reps), 0)::float8 FROM set_logs sl
           JOIN workout_sessions s ON s.id = sl.session_id
           WHERE s.athlete_id = $1 AND s.date >= $2 AND s.date <= $3 AND sl.completed) AS total_volume`,
      [userId, weekAgo, today],
    ),
    queryOne<SessionRow>(
      `${sessionSelect}
       WHERE s.athlete_id = $1 AND s.status = 'planned' AND s.date >= $2
       ORDER BY s.date ASC LIMIT 1`,
      [userId, today],
    ),
    queryOne<SessionRow>(
      `${sessionSelect}
       WHERE s.athlete_id = $1 AND s.status = 'in_progress'
       ORDER BY s.started_at DESC NULLS LAST LIMIT 1`,
      [userId],
    ),
  ]);
  return {
    sessionsThisWeek: stats?.sessions_this_week ?? 0,
    sessionsTotal: stats?.sessions_total ?? 0,
    totalSets: stats?.total_sets ?? 0,
    totalVolume: stats?.total_volume ?? 0,
    nextSession,
    inProgress,
  };
}
