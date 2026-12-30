import Link from 'next/link';
import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import { getDashboardStats, getRecentSessions } from '@/lib/queries';
import { getTodayPlan } from '@/lib/program';
import { startWorkoutAction, startSessionAction } from '@/lib/actions';
import { fmtWeight, fmtWeightValue, fmtDate } from '@/lib/format';
import { todayDate } from '@/lib/db';

function todayLabel(date: string) {
  return new Date(`${date}T00:00:00Z`)
    .toLocaleDateString('en-GB', {
      weekday: 'long', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC',
    })
    .toUpperCase();
}

function statusChip(status: string) {
  if (status === 'done') return <span className="chip chip-volt">Done</span>;
  if (status === 'in_progress') return <span className="chip chip-warn">Live</span>;
  if (status === 'skipped') return <span className="chip chip-danger">Skipped</span>;
  return <span className="chip">Planned</span>;
}

export default async function TodayPage({
  searchParams,
}: {
  searchParams: Promise<{ done?: string }>;
}) {
  const user = await requireUser();
  const unit = user.weightUnit;
  const { done } = await searchParams;
  const today = todayDate();
  const [stats, plan, recentAll] = await Promise.all([
    getDashboardStats(user.id),
    getTodayPlan(user.id),
    getRecentSessions(user.id, 12),
  ]);
  const recent = recentAll.filter((s) => s.status !== 'planned').slice(0, 6);
  const live = stats.inProgress;
  const liveMeta = live
    ? `${live.day_name}${(live.exercise_count ?? 0) > 0 ? ` · ${live.exercise_count} ${live.exercise_count === 1 ? 'exercise' : 'exercises'} · ${live.set_count ?? 0} ${(live.set_count ?? 0) === 1 ? 'set' : 'sets'} logged` : ' · no exercises added yet'}`
    : '';

  return (
    <AppShell active="/today">
      <div className="topline">
        <span>Today · {todayLabel(today)}</span>
        <span>{stats.sessionsTotal === 0 ? 'Fresh start' : `${stats.sessionsTotal} ${stats.sessionsTotal === 1 ? 'workout' : 'workouts'} logged`}</span>
      </div>

      {done === '1' && (
        <div className="notice" role="status">
          <span>Workout filed. It’s in your history and progress.</span>
          <Link href="/progress" className="mono" style={{ fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
            View progress →
          </Link>
        </div>
      )}

      <div className="page-head" style={{ marginBottom: 22 }}>
        <div>
          <p className="eyebrow">Training floor</p>
          <h1 className="page-title">
            {live ? (
              <>Workout <span className="accent">in progress.</span></>
            ) : (
              <>What are we <span className="accent">lifting</span> today?</>
            )}
          </h1>
          <p className="page-sub">
            {live
              ? `${liveMeta}. Pick up where you left off.`
              : stats.sessionsTotal === 0
                ? 'Pick any exercises from the full library, log your sets, and build your training history. No plan required.'
                : 'Start a workout and choose from the full library. Your sets, best lifts and history update as you go.'}
          </p>
        </div>
        <div>
          {live ? (
            <Link href={`/workout/${live.id}`} className="btn btn-primary btn-lg">
              Resume workout
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                <path d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </Link>
          ) : (
            <form action={startWorkoutAction}>
              <button type="submit" className="btn btn-primary btn-lg">
                Start workout
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </button>
            </form>
          )}
        </div>
      </div>

      <div className="readout">
        <div className="readout-cell">
          <div className="readout-k">Workouts</div>
          <div className="readout-v">{String(stats.sessionsTotal).padStart(2, '0')}</div>
          <div className="readout-sub">All time</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Workouts · 7 days</div>
          <div className="readout-v">{String(stats.sessionsThisWeek).padStart(2, '0')}</div>
          <div className="readout-sub">Completed</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Sets · 7 days</div>
          <div className="readout-v">{String(stats.totalSets).padStart(2, '0')}</div>
          <div className="readout-sub">Completed</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Tonnage · 7 days</div>
          <div className="readout-v">{fmtWeightValue(stats.totalVolume, unit)}<small>{unit}</small></div>
          <div className="readout-sub">Weight × reps</div>
        </div>
      </div>

      {plan && !plan.isComplete && (() => {
        const displayWeek = Math.min(plan.week, plan.totalWeeks);
        const totalSets = plan.prescriptions.reduce((n, p) => n + p.sets, 0);
        const firstRir = plan.prescriptions[0]?.rir_by_week;
        const targetRir = plan.isDeload
          ? 3
          : (firstRir?.[Math.min(displayWeek - 1, Math.max(firstRir.length - 1, 0))] ?? 2);
        const startDate = plan.session?.status === 'planned' ? plan.session.date : today;
        const blockDone = plan.weekComplete && displayWeek >= plan.totalWeeks;
        const nextWeekStart = new Date(`${String(plan.assignment.start_date).slice(0, 10)}T00:00:00Z`);
        nextWeekStart.setUTCDate(nextWeekStart.getUTCDate() + displayWeek * 7);
        return (
          <section className="sec" aria-labelledby="plan-title">
            <div className="sec-head">
              <h2 id="plan-title" className="sec-title">Optional plan</h2>
              <Link href="/plan" className="sec-meta">Open plan →</Link>
            </div>
            <div className="plan-card">
              <div>
                <p className="eyebrow" style={{ marginBottom: 6 }}>
                  {plan.assignment.mesocycle_name} · Week {displayWeek} of {plan.totalWeeks}
                  {plan.isDeload ? ' · Deload' : ''}
                </p>
                <h3 className="plan-next">{plan.day.dayName}</h3>
                <p className="plan-desc">
                  {plan.prescriptions.length} {plan.prescriptions.length === 1 ? 'movement' : 'movements'}
                  {' '}· {totalSets} working {totalSets === 1 ? 'set' : 'sets'} · Target RIR {plan.isDeload ? '3–4' : targetRir}
                </p>
              </div>
              <div>
                {plan.isUpcoming ? (
                  <span className="hint">Plan starts {fmtDate(plan.assignment.start_date)}.</span>
                ) : plan.weekComplete ? (
                  <span className="hint">
                    {blockDone
                      ? `All ${plan.totalWeeks} ${plan.totalWeeks === 1 ? 'week is' : 'weeks are'} in the books.`
                      : `Week ${displayWeek} complete. Week ${displayWeek + 1} starts ${fmtDate(nextWeekStart.toISOString().slice(0, 10))}.`}
                  </span>
                ) : live ? (
                  <span className="hint">Finish your live workout to start a planned session.</span>
                ) : plan.session?.status === 'done' ? (
                  <Link href={`/workout/${plan.session.id}`} className="btn">Review session</Link>
                ) : (
                  <form action={startSessionAction}>
                    <input type="hidden" name="assignmentId" value={plan.assignment.id} />
                    <input type="hidden" name="dayId" value={plan.day.dayId} />
                    <input type="hidden" name="week" value={plan.week} />
                    <input type="hidden" name="date" value={startDate} />
                    <button type="submit" className="btn">Start planned session</button>
                  </form>
                )}
              </div>
            </div>
          </section>
        );
      })()}

      {plan && plan.isComplete && (
        <section className="sec" aria-labelledby="plan-title">
          <div className="sec-head">
            <h2 id="plan-title" className="sec-title">Optional plan</h2>
            <Link href="/plan" className="sec-meta">Open plan →</Link>
          </div>
          <div className="plan-card">
            <div>
              <p className="eyebrow" style={{ marginBottom: 6 }}>{plan.assignment.mesocycle_name}</p>
              <h3 className="plan-next">Block complete</h3>
              <p className="plan-desc">
                All {plan.totalWeeks} {plan.totalWeeks === 1 ? 'week' : 'weeks'} are in the books. Build a new plan or keep logging free workouts.
              </p>
            </div>
            <div>
              <Link href="/plan/new" className="btn">Build a new plan</Link>
            </div>
          </div>
        </section>
      )}

      <section className="sec" aria-labelledby="recent-title">
        <div className="sec-head">
          <h2 id="recent-title" className="sec-title">Recent workouts</h2>
          <Link href="/progress" className="sec-meta">View progress →</Link>
        </div>
        {recent.length === 0 ? (
          <div className="empty" style={{ marginTop: 16 }}>
            <h2 className="empty-title">No workouts yet</h2>
            <p className="empty-sub" style={{ maxWidth: 460, margin: '0 auto 18px' }}>
              Start a workout above, pick a few exercises and log your first set.
              Everything you log shows up here and in Progress.
            </p>
          </div>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Workout</th>
                  <th className="num">Exercises</th>
                  <th className="num">Sets</th>
                  <th className="num">Volume</th>
                  <th className="num" style={{ width: 100 }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((s) => (
                  <tr key={s.id}>
                    <td className="mono">{fmtDate(s.date)}</td>
                    <td>
                      <div className="cell-title">{s.day_name}</div>
                      <div className="cell-sub">
                        {s.mesocycle_name}{s.week ? ` · W${String(s.week).padStart(2, '0')}` : ''}
                      </div>
                    </td>
                    <td className="num mono">{s.exercise_count ?? 0}</td>
                    <td className="num mono">{s.set_count ?? 0}</td>
                    <td className="num mono">{fmtWeight(s.volume ?? 0, unit)}</td>
                    <td className="num">
                      <Link href={`/workout/${s.id}`}>{statusChip(s.status)}</Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {!plan && (
        <div className="plan-promo">
          <div>
            <strong>Want structure?</strong>{' '}
            <span className="dim">Plans are optional. Build a written block when you want one.</span>
          </div>
          <Link href="/plan/new" className="btn btn-sm">Build a plan</Link>
        </div>
      )}
    </AppShell>
  );
}
