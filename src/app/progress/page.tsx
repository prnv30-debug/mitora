import Link from 'next/link';
import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import {
  getDashboardStats,
  getWeeklyVolume,
  getRecentSessions,
  getE1RMHistory,
  getTrackedExercises,
  getPersonalRecords,
  getBodyWeights,
} from '@/lib/queries';
import { fmtWeight, fmtWeightValue, fmtDate, muscleLabel, type WeightUnit } from '@/lib/format';
import { todayDate } from '@/lib/db';
import { BodyWeightForm } from './body-weight-form';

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

function LiftChart({ name, best, history, unit }: { name: string; best: number; history: Array<{ date: string; e1rm: number }>; unit: WeightUnit }) {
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
          {fmtWeight(latest.e1rm, unit)}
          {history.length > 1 && (
            <span className={`lift-chart-delta ${delta >= 0 ? 'up' : 'down'}`}>
              {delta >= 0 ? '+' : ''}{fmtWeightValue(delta, unit)}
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
        <span>Best {fmtWeight(best, unit)}</span>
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

export default async function ProgressPage({
  searchParams,
}: {
  searchParams: Promise<{ exercise?: string }>;
}) {
  const user = await requireUser();
  const unit = user.weightUnit;
  const today = todayDate();
  const { exercise } = await searchParams;
  const [stats, volume, recentAll, tracked, prs, weights] = await Promise.all([
    getDashboardStats(user.id),
    getWeeklyVolume(user.id),
    getRecentSessions(user.id, 12),
    getTrackedExercises(user.id),
    getPersonalRecords(user.id),
    getBodyWeights(user.id),
  ]);
  const sessions = recentAll.filter((s) => s.status !== 'planned').slice(0, 10);
  const selected = tracked.find((t) => t.id === exercise) ?? tracked[0] ?? null;
  const historyDesc = selected ? await getE1RMHistory(user.id, selected.id, 10) : [];
  const history = [...historyDesc].reverse();
  const best = selected?.best_e1rm ?? 0;

  return (
    <AppShell active="/progress">
      <div className="topline">
        <span>Progress · {user.name}</span>
        <span>{stats.sessionsTotal} {stats.sessionsTotal === 1 ? 'workout' : 'workouts'} on file</span>
      </div>

      <div className="page-head">
        <div>
          <p className="eyebrow">The ledger</p>
          <h1 className="page-title">Progress.</h1>
          <p className="page-sub">
            Every logged set counts. Pick any exercise to see its estimated 1RM
            trend, and see where your weekly hard sets land by muscle.
          </p>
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
          <div className="readout-k">Tonnage · 7 days</div>
          <div className="readout-v">{fmtWeightValue(stats.totalVolume, unit)}<small>{unit}</small></div>
          <div className="readout-sub">Weight × reps</div>
        </div>
        <div className="readout-cell">
          <div className="readout-k">Exercises tracked</div>
          <div className="readout-v">{String(tracked.length).padStart(2, '0')}</div>
          <div className="readout-sub">With logged sets</div>
        </div>
      </div>

      <div className="split" style={{ marginTop: 36 }}>
        <section aria-labelledby="volume-title">
          <div className="sec-head">
            <h2 id="volume-title" className="sec-title">Hard sets by muscle</h2>
            <span className="sec-meta">Last 7 days · {stats.totalSets} sets</span>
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
                Counted as primary = 1 set, secondary = 0.5 set. Amber passes MRV, which is
                often too much for one week. Individual variation applies.
              </p>
            </div>
          )}
        </section>

        <section aria-labelledby="e1rm-title">
          <div className="sec-head">
            <h2 id="e1rm-title" className="sec-title">Estimated 1RM</h2>
            <span className="sec-meta">Epley estimate</span>
          </div>
          {tracked.length === 0 || !selected ? (
            <div className="empty" style={{ marginTop: 16 }}>
              <p className="empty-sub">
                Log a completed set for any exercise and its trend will appear here.
              </p>
            </div>
          ) : (
            <div className="panel" style={{ marginTop: 16, padding: '0 16px 12px' }}>
              <form method="get" action="/progress" className="trend-picker">
                <label htmlFor="exercise-select" className="eyebrow">Exercise</label>
                <select
                  key={selected.id}
                  id="exercise-select"
                  name="exercise"
                  className="inp"
                  defaultValue={selected.id}
                >
                  {tracked.map((ex) => (
                    <option key={ex.id} value={ex.id}>{ex.name}</option>
                  ))}
                </select>
                <button type="submit" className="btn btn-sm">View trend</button>
              </form>
              {history.length > 0 ? (
                <LiftChart name={selected.name} best={best} history={history} unit={unit} />
              ) : (
                <div className="empty-chart" style={{ margin: '16px 0' }}>
                  This exercise doesn’t have completed sets yet.
                </div>
              )}
              <p className="hint" style={{ marginTop: 10, lineHeight: 1.6 }}>
                Best set per day, up to the last 10 training days. e1RM = weight × (1 + reps ÷ 30).
              </p>
            </div>
          )}
        </section>
      </div>

      <section className="sec" aria-labelledby="tracked-title">
        <div className="sec-head">
          <h2 id="tracked-title" className="sec-title">Tracked exercises</h2>
          <span className="sec-meta">{tracked.length} exercises · pick one to chart</span>
        </div>
        {tracked.length === 0 ? (
          <div className="empty" style={{ marginTop: 16 }}>
            <p className="empty-sub">No completed sets yet. Log a workout and your exercises will show up here.</p>
          </div>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Exercise</th>
                  <th>Primary muscle</th>
                  <th className="num">Sets logged</th>
                  <th className="num">Best e1RM</th>
                  <th className="num">Last done</th>
                </tr>
              </thead>
              <tbody>
                {tracked.map((ex) => (
                  <tr key={ex.id} className={ex.id === selected?.id ? 'row-selected' : undefined}>
                    <td>
                      <Link href={`/progress?exercise=${encodeURIComponent(ex.id)}#e1rm-title`} className="cell-title">
                        {ex.name}
                      </Link>
                    </td>
                    <td className="dim">{ex.primary_muscles.map(muscleLabel).join(' / ')}</td>
                    <td className="num mono">{ex.set_count}</td>
                    <td className="num mono">{fmtWeight(ex.best_e1rm, unit)}</td>
                    <td className="num mono">{fmtDate(ex.last_date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="sec" aria-labelledby="pr-title">
        <div className="sec-head">
          <h2 id="pr-title" className="sec-title">Personal records</h2>
          <span className="sec-meta">Best sets · all time</span>
        </div>
        {prs.length === 0 ? (
          <div className="empty" style={{ marginTop: 16 }}>
            <p className="empty-sub">Log a weighted set and your best lifts will show up here.</p>
          </div>
        ) : (
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr>
                  <th>Exercise</th>
                  <th className="num">Best e1RM</th>
                  <th className="num">Heaviest weight</th>
                  <th className="num">Reps</th>
                  <th className="num">Last done</th>
                </tr>
              </thead>
              <tbody>
                {prs.map((pr) => (
                  <tr key={pr.id}>
                    <td>
                      <Link href={`/progress?exercise=${encodeURIComponent(pr.id)}#e1rm-title`} className="cell-title">
                        {pr.name}
                      </Link>
                      <div className="cell-sub">{pr.primary_muscles.map(muscleLabel).join(' / ')}</div>
                    </td>
                    <td className="num mono">{fmtWeight(pr.best_e1rm, unit)}</td>
                    <td className="num mono">{fmtWeight(pr.best_weight, unit)}</td>
                    <td className="num mono">{pr.best_reps}</td>
                    <td className="num mono">{fmtDate(pr.last_date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="sec" aria-labelledby="body-weight-title">
        <div className="sec-head">
          <h2 id="body-weight-title" className="sec-title">Body weight</h2>
          <span className="sec-meta">{weights.length > 0 ? `Latest ${fmtWeight(weights[0]!.weight_kg, unit)}` : 'Track over time'}</span>
        </div>
        <p className="page-sub" style={{ marginTop: 14 }}>
          Log your body weight for the day. One entry per date; saving again replaces it.
        </p>
        <BodyWeightForm unit={unit} today={today} />
        {weights.length > 0 && (
          <div className="tbl-wrap" style={{ marginTop: 20 }}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Date</th>
                  <th className="num">Weight</th>
                </tr>
              </thead>
              <tbody>
                {weights.map((w) => (
                  <tr key={w.id}>
                    <td className="mono">{fmtDate(w.date)}</td>
                    <td className="num mono">{fmtWeight(w.weight_kg, unit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="sec" aria-labelledby="history-title">
        <div className="sec-head">
          <h2 id="history-title" className="sec-title">Workout history</h2>
          <span className="sec-meta">Last {sessions.length}</span>
        </div>
        {sessions.length === 0 ? (
          <div className="empty" style={{ marginTop: 16 }}>
            <p className="empty-sub">No workouts yet. Open Today and start the first one.</p>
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
                  <th className="num">Status</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td className="mono">{fmtDate(s.date)}</td>
                    <td>
                      <Link href={`/workout/${s.id}`} className="cell-title">{s.day_name}</Link>
                      <div className="cell-sub">
                        {s.mesocycle_name}{s.week ? ` · W${String(s.week).padStart(2, '0')}` : ''}
                      </div>
                    </td>
                    <td className="num mono">{s.exercise_count ?? 0}</td>
                    <td className="num mono">{s.set_count ?? 0}</td>
                    <td className="num mono">{fmtWeight(s.volume ?? 0, unit)}</td>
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
