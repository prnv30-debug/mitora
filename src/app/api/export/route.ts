import { NextResponse } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { query } from '@/lib/db';
import { rateLimitDb } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

function csvCell(v: unknown): string {
  let s = v == null ? '' : String(v);
  // Neutralise formulas hidden behind leading whitespace or control characters.
  if (/^[\s\u0000-\u001f\u007f]*[=+\-@]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function GET() {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  const rl = await rateLimitDb(`export:${user.id}`, 10, 60);
  if (!rl.ok) {
    return NextResponse.json({ error: 'Too many exports' }, { status: 429, headers: { 'Retry-After': String(rl.retryInSec) } });
  }
  const rows = await query<{
    date: string;
    week: number | null;
    day: string;
    exercise: string;
    set_index: number;
    weight_kg: number;
    reps: number;
    rir: number;
    completed: boolean;
    note: string | null;
  }>(
    `SELECT s.date, s.week, COALESCE(d.name, 'Workout') AS day, e.name AS exercise, l.set_index,
            l.weight_kg, l.reps, l.rir, l.completed, s.note
     FROM set_logs l
     JOIN workout_sessions s ON s.id = l.session_id
     LEFT JOIN days d ON d.id = s.day_id
     LEFT JOIN prescriptions p ON p.id = l.prescription_id
     LEFT JOIN session_exercises se ON se.id = l.session_exercise_id
     JOIN exercises e ON e.id = l.exercise_id
     WHERE s.athlete_id = $1
     ORDER BY s.date, COALESCE(p.order_index, se.order_index, 0), l.set_index`,
    [user.id],
  );
  const lines = ['date,week,day,exercise,set,weight_kg,reps,rir,completed,session_note'];
  for (const r of rows) {
    lines.push(
      [r.date, r.week ?? '', r.day, r.exercise, r.set_index + 1, r.weight_kg, r.reps, r.rir, r.completed, r.note ?? '']
        .map(csvCell)
        .join(','),
    );
  }
  const filename = `mitora-sets-${new Date().toISOString().slice(0, 10)}.csv`;
  return new NextResponse(lines.join('\r\n') + '\r\n', {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'no-store',
    },
  });
}
