import { queryOne, query, todayDate } from './db';
import { getPrescriptionsForDay, type AssignmentRow, type RxRow, type SessionRow } from './queries';

export type DaySlot = {
  dayId: string;
  dayName: string;
  dayIndex: number;
};

export function getWeekNumber(startDate: string, today: string, totalWeeks: number): number {
  const s = new Date(startDate + 'T00:00:00Z').getTime();
  const t = new Date(today + 'T00:00:00Z').getTime();
  const diffDays = Math.floor((t - s) / 86400000);
  const week = Math.floor(Math.max(0, diffDays) / 7) + 1;
  return Math.min(week, totalWeeks + 1);
}

export async function getDaySlots(mesocycleId: string): Promise<DaySlot[]> {
  const rows = await query<{ id: string; name: string; order_index: number }>(
    'SELECT id, name, order_index FROM days WHERE mesocycle_id = $1 ORDER BY order_index',
    [mesocycleId],
  );
  return rows.map((r) => ({ dayId: r.id, dayName: r.name, dayIndex: r.order_index }));
}

export type TodayPlan = {
  assignment: AssignmentRow;
  week: number;
  totalWeeks: number;
  day: DaySlot;
  session: SessionRow | null;
  prescriptions: RxRow[];
  isDeload: boolean;
  isComplete: boolean;
  isUpcoming: boolean;
  weekComplete: boolean;
};

export async function getTodayPlan(userId: string): Promise<TodayPlan | null> {
  const assignment = await queryOne<AssignmentRow>(
    `SELECT a.*, m.name AS mesocycle_name, m.weeks, u.name AS athlete_name, u.email AS athlete_email
     FROM assignments a
     JOIN mesocycles m ON m.id = a.mesocycle_id
     JOIN users u ON u.id = a.athlete_id
     WHERE a.athlete_id = $1 AND a.active
     ORDER BY a.created_at DESC LIMIT 1`,
    [userId],
  );
  if (!assignment) return null;

  const today = todayDate();
  const week = getWeekNumber(assignment.start_date, today, assignment.weeks);
  const isComplete = week > assignment.weeks;
  const isUpcoming = today < assignment.start_date;
  const clampedWeek = Math.min(week, assignment.weeks);
  const days = await getDaySlots(assignment.mesocycle_id);
  if (days.length === 0) return null;

  const doneThisWeek = await query<{ day_id: string }>(
    `SELECT day_id FROM workout_sessions
     WHERE assignment_id = $1 AND week = $2 AND status = 'done'`,
    [assignment.id, clampedWeek],
  );
  const doneSet = new Set(doneThisWeek.map((r) => r.day_id));

  const inProgress = await queryOne<SessionRow>(
    `SELECT s.*, d.name AS day_name, m.name AS mesocycle_name, m.weeks AS total_weeks
     FROM workout_sessions s JOIN days d ON d.id = s.day_id JOIN mesocycles m ON m.id = s.mesocycle_id
     WHERE s.assignment_id = $1 AND s.status = 'in_progress'
     ORDER BY s.started_at DESC LIMIT 1`,
    [assignment.id],
  );
  if (inProgress) {
    const day = days.find((d) => d.dayId === inProgress.day_id) ?? days[0]!;
    const prescriptions = await getPrescriptionsForDay(day.dayId, assignment.id);
    const liveWeek = inProgress.week ?? clampedWeek;
    return {
      assignment,
      week: liveWeek,
      totalWeeks: assignment.weeks,
      day,
      session: inProgress,
      prescriptions,
      isDeload: liveWeek >= assignment.weeks,
      isComplete: false,
      isUpcoming: false,
      weekComplete: false,
    };
  }

  const weekComplete = !isUpcoming && !isComplete && days.every((d) => doneSet.has(d.dayId));
  const nextDay = days.find((d) => !doneSet.has(d.dayId)) ?? days[0]!;
  const isDeload = clampedWeek >= assignment.weeks;

  const planned = weekComplete || isUpcoming
    ? null
    : await queryOne<SessionRow>(
        `SELECT s.*, d.name AS day_name, m.name AS mesocycle_name, m.weeks AS total_weeks
         FROM workout_sessions s JOIN days d ON d.id = s.day_id JOIN mesocycles m ON m.id = s.mesocycle_id
         WHERE s.assignment_id = $1 AND s.day_id = $2 AND s.week = $3
           AND s.status = 'planned' AND s.date <= $4
         ORDER BY s.date DESC LIMIT 1`,
        [assignment.id, nextDay.dayId, clampedWeek, today],
      );

  const prescriptions = await getPrescriptionsForDay(nextDay.dayId, assignment.id);
  return {
    assignment,
    week: clampedWeek,
    totalWeeks: assignment.weeks,
    day: nextDay,
    session: planned,
    prescriptions,
    isDeload,
    isComplete,
    isUpcoming,
    weekComplete,
  };
}

export async function getMesocycleVolume(mesocycleId: string): Promise<{ muscle: string; sets: number }[]> {
  const rows = await query<{ sets: number; primary_muscles: string[] }>(
    `SELECT p.sets, e.primary_muscles FROM prescriptions p
     JOIN days d ON d.id = p.day_id
     JOIN exercises e ON e.id = p.exercise_id
     WHERE d.mesocycle_id = $1`,
    [mesocycleId],
  );
  const map = new Map<string, number>();
  for (const r of rows) {
    for (const m of r.primary_muscles) {
      map.set(m, (map.get(m) ?? 0) + r.sets);
    }
  }
  return [...map.entries()].map(([muscle, sets]) => ({ muscle, sets })).sort((a, b) => b.sets - a.sets);
}
