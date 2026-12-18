import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import { getDashboardStats, getWeeklyVolume, getRecentSessions, getExercises, getE1RMHistory, getExerciseBestE1RM } from '@/lib/queries';
import { fmtKg, fmtDate, muscleLabel } from '@/lib/format';

const MAIN_LIFTS = ['Barbell Back Squat', 'Barbell Bench Press', 'Barbell Row', 'Overhead Press'];
const MEV = 8;
const MRV = 22;
const SCALE = 30;

function chartPoints(values: number[]) {
  const w = 288;
  const h = 72;
  const pad = 6;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = Math.max(1, max - min);
  return values.map((v, i) => {
    const x = pad + (i / Math.max(1, values.length - 1)) * (w - pad * 2);
    const y = pad + (1 - (v - min) / range) * (h - pad * 2);
    return [x + 6, y + 6] as const;
  });
}

function LiftChart({ name, best, history }: { name: string; best: number; history: Array<{ date: string; e1rm: number }> }) {
  const points = chartPoints(history.map((h) => h.e1rm));
  const path = points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
  const first = history[0]!;
  const latest = history[history.length - 1]!;
  const delta = latest.e1rm - first.e1rm;
  const [lastX, lastY] = points[points.length - 1]!;

  return (
    <div className="lift-chart">
      <div className="lift-chart-head">
        <span className="lift-chart-name">{name}</span>
        <span className="lift-chart-now">
          {fmtKg(latest.e1rm)} kg
          {history.length > 1 && (
            <span className={`lift-chart-delta ${delta >= 0 ? 'up' : 'down'}`}>
              {delta >= 0 ? '+' : ''}{fmtKg(delta)}
            </span>
          )}
        </span>
      </div>
      <svg className="chart-wrap" viewBox="0 0 300 84" role="img" aria-label={`${name} estimated one rep max trend`}>
        {[6, 42, 78].map((y) => (
          <line key={y} x1="6" x2="294" y1={y} y2={y} className="chart-grid" />
        ))}
        <path d={path} className="chart-line" />
        {points.slice(0, -1).map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r="1.8" className="chart-dot" />
        ))}
        <circle cx={lastX} cy={lastY} r="2.6" className="chart-dot chart-dot-last" />
      </svg>
      <div className="row-between hint" style={{ marginTop: 4 }}>
        <span>{fmtDate(first.date)}</span>
        <span>Best {fmtKg(best)} kg</span>
        <span>{fmtDate(latest.date)}</span>
      </div>
    </div>
  );
}

function statusChip(status: string) {
  if (status === 'done') return <span className="chip chip-volt">Done</span>;
  if (status === 'in_progress') return <span className="chip chip-warn">Live</span>;
  if (status === 'skipped') return <span className="chip chip-danger">Skipped</span>;
  return <span className="chip">Planned</span>;
}

export default async function ProgressPage() {
  const user = await requireUser();
  const stats = await getDashboardStats(user.id);
  const volume = await getWeeklyVolume(user.id);
  const sessions = await getRecentSessions(user.id, 12);
  const exercises = await getExercises();

  const lifts = await Promise.all(
    MAIN_LIFTS.map(async (name) => {
      const ex = exercises.find((e) => e.name === name);
      if (!ex) return null;
      const [history, best] = await Promise.all([
        getE1RMHistory(user.id, ex.id, 10),
        getExerciseBestE1RM(user.id, ex.id),
      ]);
      return { name, history: [...history].reverse(), best };
    }),
  ).then((rows) => rows.filter((r): r is NonNullable<typeof r> => r !== null && r.history.length > 0));

  const doneSessions = sessions.filter((s) => s.status === 'done').length;

  return (
    <AppShell active="/progress">
      <div className="topline">
        <span>Progress · {user.name}</span>
        <span>{doneSessions} sessions on file</span>
      </div>

      <div className="page-head">
        <div>
          <p className="eyebrow">The ledger</p>
          <h1 className="page-title">Progress.</h1>
          <p className="page-sub">
            Only logged sets count. Volume is hard sets (RIR ≤ 4) from the last
            seven days; e1RM is Epley from your best set per day.
          </p>
        </div>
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
          <div className="readout-sub">All muscles</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Tonnage · 7 days</div>
          <div className="readout-v">{fmtKg(stats.totalVolume)}<small>kg</small></div>
          <div className="readout-sub">Weight × reps</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Lifts tracked</div>
          <div className="readout-v">{String(lifts.length).padStart(2, '0')}</div>
          <div className="readout-sub">e1RM trends</div>
        </div>
      </div>

      <div className="split" style={{ marginTop: 36 }}>
        <section aria-labelledby="volume-title">
          <div className="sec-head">
            <h2 id="volume-title" className="sec-title">Hard sets by muscle</h2>
            <span className="sec-meta">Last 7 days</span>
          </div>
          {volume.length === 0 ? (
            <div className="empty" style={{ marginTop: 16 }}>
              <p className="empty-sub">No hard sets logged in the last seven days.</p>
            </div>
          ) : (
            <div style={{ marginTop: 10 }}>
              <div className="ruler-scale" aria-hidden="true">
                <span />
                <div className="ruler-scale-bar">
                  <span>0</span>
                  <span>MEV {MEV}</span>
                  <span>MAV 16</span>
                  <span>MRV {MRV}</span>
                </div>
                <span />
              </div>
              {volume.map((v) => {
                const zone = v.sets > MRV ? 'high' : v.sets >= MEV ? 'in' : undefined;
                return (
                  <div key={v.muscle} className="ruler-row">
                    <span className="ruler-label">{muscleLabel(v.muscle)}</span>
                    <div className="ruler-track">
                      <div className="ruler-fill" data-zone={zone} style={{ width: `${Math.min(100, (v.sets / SCALE) * 100)}%` }} />
                    </div>
                    <span className="ruler-value">{v.sets}</span>
                  </div>
                );
              })}
              <p className="hint" style={{ marginTop: 12, lineHeight: 1.7 }}>
                Counted as primary = 1 set, secondary = 0.5 set. Amber passes MRV —
                often too much for one week; individual variation applies.
              </p>
            </div>
          )}
        </section>

        <section aria-labelledby="e1rm-title">
          <div className="sec-head">
            <h2 id="e1rm-title" className="sec-title">e1RM trends</h2>
            <span className="sec-meta">Epley estimate</span>
          </div>
          <div className="panel" style={{ marginTop: 16, padding: '0 16px' }}>
            {lifts.length === 0 ? (
              <div className="empty-chart" style={{ margin: '16px 0' }}>
                Log the main lifts to build a trend. Best set per day, last 10 sessions.
              </div>
            ) : (
              lifts.map((lift) => <LiftChart key={lift.name} {...lift} />)
            )}
          </div>
        </section>
      </div>

      <section className="sec" aria-labelledby="history-title">
        <div className="sec-head">
          <h2 id="history-title" className="sec-title">Session history</h2>
          <span className="sec-meta">Last {sessions.length}</span>
        </div>
        {sessions.length === 0 ? (
          <div className="empty" style={{ marginTop: 16 }}>
            <p className="empty-sub">No sessions yet. Open Today and start the first one.</p>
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
                  <th className="num">Status</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="mono">{fmtDate(s.date)}</td>
                    <td className="cell-title">{s.day_name}</td>
                    <td className="dim">{s.mesocycle_name}</td>
                    <td className="num mono">{String(s.week).padStart(2, '0')}</td>
                    <td className="num">{statusChip(s.status)}</td>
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
