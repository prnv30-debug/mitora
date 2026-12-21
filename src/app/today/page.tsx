import Link from 'next/link';
import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import { getDashboardStats, getRecentSessions } from '@/lib/queries';
import { getTodayPlan } from '@/lib/program';
import { startSessionAction } from '@/lib/actions';
import { fmtKg, fmtDate } from '@/lib/format';
import { todayDate } from '@/lib/db';

const protocol = [
  {
    title: 'Top range → load',
    text: 'Every set at the target RIR reaches the top of the rep range. Next exposure adds one step — 2.5 kg unless the block says otherwise.',
  },
  {
    title: 'In range → reps',
    text: 'Sets land inside the range but short of the ceiling. Hold the load and add reps; double progression before load.',
  },
  {
    title: 'Miss → hold',
    text: 'Below the rep floor, or RIR runs hotter than prescribed. Hold the load. Two failed exposures in a row cut 5%.',
  },
  {
    title: 'Deload → rebuild',
    text: 'The final week drops load 5% and parks RIR at 3–4. Recover, then start the next block at the new baseline.',
  },
];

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
  const { done } = await searchParams;
  const stats = await getDashboardStats(user.id);
  const plan = await getTodayPlan(user.id);
  const recent = await getRecentSessions(user.id, 6);
  const today = todayDate();

  if (!plan) {
    return (
      <AppShell active="/today">
        <div className="topline">
          <span>Today · {todayLabel(today)}</span>
          <span>No active block</span>
        </div>
        <div className="page-head">
          <div>
            <p className="eyebrow">Training floor</p>
            <h1 className="page-title">
              Nothing <span className="accent">running.</span>
            </h1>
            <p className="page-sub">
              A block is a written plan: weeks, training days, exercises, sets,
              rep ranges and RIR targets. Build one and assign it to yourself.
            </p>
          </div>
          <Link href="/plan/new" className="btn btn-primary btn-lg">Build a mesocycle</Link>
        </div>
        <div className="empty">
          <h2 className="empty-title">The ledger is empty</h2>
          <p className="empty-sub" style={{ maxWidth: 460, margin: '0 auto 18px' }}>
            No active block. Build a mesocycle, then assign it to yourself from
            the block page. New accounts start with a clean five-week block
            dated today.
          </p>
          <div className="row" style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link href="/plan" className="btn">Open plan</Link>
          </div>
        </div>
      </AppShell>
    );
  }

  const { assignment, week, totalWeeks, day, session, prescriptions, isDeload, isComplete } = plan;
  const displayWeek = Math.min(week, totalWeeks);
  const totalSets = prescriptions.reduce((n, p) => n + p.sets, 0);
  const isDone = session?.status === 'done';
  const isLive = session?.status === 'in_progress';
  const targetRir = (rir: number[]) =>
    isDeload ? Math.max(4, rir[rir.length - 1] ?? 2) : (rir[Math.min(displayWeek - 1, rir.length - 1)] ?? 2);

  const weekState = (w: number) => {
    if (isComplete) return w === totalWeeks ? 'deload' : 'done';
    if (w === displayWeek) return isDeload ? 'deload' : 'current';
    if (w < displayWeek) return 'done';
    if (w === totalWeeks) return 'deload';
    return undefined;
  };

  return (
    <AppShell active="/today">
      <div className="topline">
        <span>Today · {todayLabel(today)}</span>
        <span>
          {assignment.mesocycle_name} · W{String(displayWeek).padStart(2, '0')}
        </span>
      </div>

      {done === '1' && (
        <div className="notice" role="status">
          <span>Session filed. Progression has been applied to the next exposure.</span>
          <Link href="/progress" className="mono" style={{ fontSize: 9, letterSpacing: '0.1em', textTransform: 'uppercase' }}>
            View ledger →
          </Link>
        </div>
      )}

      <div className="page-head" style={{ marginBottom: 22 }}>
        <div>
          <p className="eyebrow">Training floor</p>
          <h1 className="page-title">
            {isComplete ? <>Block <span className="accent">complete.</span></> : (
              <>
                {day.dayName}
                {isDeload ? <span className="accent"> week.</span> : null}
              </>
            )}
          </h1>
          <p className="page-sub">
            {isComplete
              ? `${assignment.mesocycle_name} is finished. Assign a new block or re-run this one to keep progressing.`
              : isDeload
                ? `${assignment.mesocycle_name} · Deload week: load −5%, RIR 3–4. Show up, move well, leave.`
                : `${assignment.mesocycle_name} · Week ${displayWeek} of ${totalWeeks} · Target RIR ${prescriptions[0] ? targetRir(prescriptions[0].rir_by_week) : 2} on the top sets.`}
          </p>
        </div>
        {!isComplete && (
          <div>
            {isLive || isDone ? (
              <Link href={`/workout/${session!.id}`} className="btn btn-primary btn-lg">
                {isDone ? 'Review session' : 'Resume session'}
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </Link>
            ) : (
              <form action={startSessionAction}>
                <input type="hidden" name="assignmentId" value={assignment.id} />
                <input type="hidden" name="dayId" value={day.dayId} />
                <input type="hidden" name="week" value={week} />
                <input type="hidden" name="date" value={today} />
                <button type="submit" className="btn btn-primary btn-lg">
                  Start session
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                    <path d="M5 12h14M13 6l6 6-6 6" />
                  </svg>
                </button>
              </form>
            )}
          </div>
        )}
      </div>

      <div className="readout">
        <div className="readout-cell">
          <div className="readout-k">Sessions · 7 days</div>
          <div className="readout-v">{String(stats.sessionsThisWeek).padStart(2, '0')}</div>
          <div className="readout-sub">Completed</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Hard sets · 7 days</div>
          <div className="readout-v">{String(stats.totalSets).padStart(2, '0')}</div>
          <div className="readout-sub">RIR ≤ 4</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Tonnage · 7 days</div>
          <div className="readout-v">{fmtKg(stats.totalVolume)}<small>kg</small></div>
          <div className="readout-sub">Weight × reps</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Block position</div>
          <div className="readout-v">
            {String(displayWeek).padStart(2, '0')}
            <small>/ {String(totalWeeks).padStart(2, '0')}</small>
          </div>
          <div className="readout-sub">{isDeload ? 'Deload week' : `Week ${displayWeek} of ${totalWeeks}`}</div>
        </div>
      </div>

      <div className="weeks" style={{ marginTop: 16, gridTemplateColumns: `repeat(${totalWeeks}, minmax(0, 1fr))` }}>
        {Array.from({ length: totalWeeks }, (_, i) => {
          const w = i + 1;
          const state = weekState(w);
          return (
            <div key={w} className="week-cell" data-state={state}>
              <div className="wk-k">Week {String(w).padStart(2, '0')}</div>
              <div className="wk-v">{w === totalWeeks ? 'DL' : `RIR ${targetRir(prescriptions[0]?.rir_by_week ?? [3])}`}</div>
            </div>
          );
        })}
      </div>

      {!isComplete && (
        <div className="hero">
          <div className="hero-main">
            <div className="eyebrow" style={{ marginBottom: 14 }}>
              Today’s exposure · {day.dayName}
            </div>
            <div className="hero-day">
              {prescriptions.length > 0 ? day.dayName : 'Rest'}
              <span className="slash">/</span>
              <span className="em">{String(totalSets).padStart(2, '0')}</span>
            </div>
            <div className="hero-meta">
              <span><strong>{prescriptions.length}</strong> movements</span>
              <span><strong>{totalSets}</strong> working sets</span>
              <span><strong>{isDeload ? 'RIR 3–4' : `RIR ${prescriptions[0] ? targetRir(prescriptions[0].rir_by_week) : 2}`}</strong> target</span>
              <span><strong>{isLive ? 'Live' : isDone ? 'Filed' : 'Not started'}</strong></span>
            </div>
            <div className="hero-actions">
              {session ? (
                <Link href={`/workout/${session.id}`} className={`btn ${isDone ? '' : 'btn-primary'}`}>
                  {isDone ? 'Review logged session' : 'Open live session'}
                </Link>
              ) : (
                <form action={startSessionAction}>
                  <input type="hidden" name="assignmentId" value={assignment.id} />
                  <input type="hidden" name="dayId" value={day.dayId} />
                  <input type="hidden" name="week" value={week} />
                  <input type="hidden" name="date" value={today} />
                  <button type="submit" className="btn btn-primary">Start session →</button>
                </form>
              )}
              <Link href="/plan" className="btn btn-ghost">View block</Link>
            </div>
          </div>
          <div className="hero-side">
            <div className="hero-side-label">Prescription readout</div>
            <div className="hero-list">
              {prescriptions.map((p) => {
                const rir = targetRir(p.rir_by_week);
                return (
                  <div key={p.id} className="hero-lift">
                    <span className="lift-name">{p.exercise_name}</span>
                    <span className="lift-rx">{p.sets} × {p.rep_min}–{p.rep_max} @ RIR {rir}</span>
                    <span className="lift-load">{fmtKg(p.load_kg)} kg</span>
                  </div>
                );
              })}
              {prescriptions.length === 0 && (
                <p className="hint">No prescriptions on this day. Edit the block to add movements.</p>
              )}
            </div>
          </div>
        </div>
      )}

      <div className="split" style={{ marginTop: 36 }}>
        <section aria-labelledby="prescription-title">
          <div className="sec-head">
            <h2 id="prescription-title" className="sec-title">Prescription</h2>
            <span className="sec-meta">Sets · reps · load · rest</span>
          </div>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th style={{ width: 40 }}>#</th>
                  <th>Exercise</th>
                  <th className="num">Sets × reps</th>
                  <th className="num">Load</th>
                  <th className="num">Rest</th>
                  <th className="num">RIR</th>
                </tr>
              </thead>
              <tbody>
                {prescriptions.map((p, i) => (
                  <tr key={p.id}>
                    <td className="mono dim">{String(i + 1).padStart(2, '0')}</td>
                    <td>
                      <div className="cell-title">{p.exercise_name}</div>
                      <div className="cell-sub">{p.primary_muscles.join(' / ').replace(/_/g, ' ')}</div>
                    </td>
                    <td className="num mono">{p.sets} × {p.rep_min}–{p.rep_max}</td>
                    <td className="num mono">{fmtKg(p.load_kg)} kg</td>
                    <td className="num mono dim">{Math.round(p.rest_sec / 60)} min</td>
                    <td className="num mono">{targetRir(p.rir_by_week)}</td>
                  </tr>
                ))}
                {prescriptions.length === 0 && (
                  <tr>
                    <td colSpan={6} className="dim" style={{ padding: 24, textAlign: 'center' }}>
                      This day has no prescriptions.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <aside aria-labelledby="protocol-title">
          <div className="sec-head">
            <h2 id="protocol-title" className="sec-title">Progression rules</h2>
            <span className="sec-meta">Deterministic</span>
          </div>
          <div className="rules" style={{ gridTemplateColumns: '1fr' }}>
            {protocol.map((rule, i) => (
              <div key={rule.title} className="rule">
                <div className="rule-k">{String(i + 1).padStart(2, '0')}</div>
                <div className="rule-t">{rule.title}</div>
                <p className="rule-d">{rule.text}</p>
              </div>
            ))}
          </div>
        </aside>
      </div>

      <section className="sec" aria-labelledby="recent-title">
        <div className="sec-head">
          <h2 id="recent-title" className="sec-title">Recent sessions</h2>
          <Link href="/progress" className="sec-meta">Full ledger →</Link>
        </div>
        {recent.length === 0 ? (
          <div className="empty" style={{ marginTop: 16 }}>
            <p className="empty-sub">No sessions written yet. Start today’s exposure above.</p>
          </div>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Day</th>
                  <th>Block</th>
                  <th className="num">Week</th>
                  <th className="num" style={{ width: 100 }}>Status</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((s) => (
                  <tr key={s.id}>
                    <td className="mono">{fmtDate(s.date)}</td>
                    <td className="cell-title">{s.day_name}</td>
                    <td className="dim">{s.mesocycle_name}</td>
                    <td className="num mono">{String(s.week).padStart(2, '0')}</td>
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

    </AppShell>
  );
}
