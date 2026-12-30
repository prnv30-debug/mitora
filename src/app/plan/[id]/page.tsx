import { notFound } from 'next/navigation';
import Link from 'next/link';
import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import { getMesocycle, getDays, getPrescriptionsForMeso, getWorkspacesForUser, getAssignmentsForAthleteInWorkspace } from '@/lib/queries';
import { fmtWeight, fmtDate, muscleLabel } from '@/lib/format';
import { ActivatePlanForm } from './activate-form';
import { duplicateMesocycleAction } from '@/lib/actions';

const MEV = 8;
const MRV = 22;
const SCALE = 30;

export default async function MesocyclePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const unit = user.weightUnit;
  const { id } = await params;
  const [meso, workspaces] = await Promise.all([getMesocycle(id), getWorkspacesForUser(user.id)]);
  if (!meso) notFound();
  const ws = workspaces.find((w) => w.id === String(meso.workspace_id) && w.role === 'coach');
  if (!ws) notFound();
  const [days, rxs, allAssignments] = await Promise.all([
    getDays(id),
    getPrescriptionsForMeso(id),
    getAssignmentsForAthleteInWorkspace(user.id, ws.id),
  ]);
  const assignments = allAssignments.filter((a) => a.mesocycle_id === id);
  const volumeMap = new Map<string, number>();
  for (const rx of rxs) {
    for (const muscle of rx.primary_muscles) {
      volumeMap.set(muscle, (volumeMap.get(muscle) ?? 0) + Number(rx.sets));
    }
  }
  const volume = [...volumeMap.entries()]
    .map(([muscle, sets]) => ({ muscle, sets }))
    .sort((a, b) => b.sets - a.sets);
  const byDay = new Map<string, typeof rxs>();
  for (const rx of rxs) {
    const arr = byDay.get(rx.day_id) ?? [];
    arr.push(rx);
    byDay.set(rx.day_id, arr);
  }
  const totalSets = rxs.reduce((n, r) => n + r.sets, 0);
  const activeCount = assignments.filter((a) => a.active).length;

  const rirPlan = rxs[0]?.rir_by_week ?? [];
  const weekRows = Array.from({ length: Number(meso.weeks) }, (_, i) => {
    const week = i + 1;
    const deload = week >= Number(meso.weeks);
    return { week, deload, rir: deload ? null : (rirPlan[Math.min(week - 1, Math.max(0, rirPlan.length - 1))] ?? null) };
  });

  return (
    <AppShell active="/plan">
      <div className="topline">
        <Link href={`/plan?workspace=${encodeURIComponent(ws.id)}`}>← Plan</Link>
        <span>{String(meso.goal)} · {Number(meso.weeks)} weeks · {activeCount} active</span>
      </div>

      <div className="page-head">
        <div>
          <p className="eyebrow">Mesocycle · {ws?.name ?? 'Workspace'}</p>
          <h1 className="page-title">{String(meso.name)}</h1>
          <p className="page-sub">
            {days.length} training days · {rxs.length} prescriptions · {totalSets} working
            sets per full week. Loads move by the deterministic RIR protocol.
          </p>
        </div>
        <div className="stack-sm" style={{ alignItems: 'flex-end' }}>
          <span className="eyebrow">RIR curve</span>
          <span className="mono" style={{ fontSize: 20, letterSpacing: '0.06em' }}>
            {rirPlan.join(' → ') || '—'}
            <span className="dim" style={{ fontSize: 11 }}> + DL</span>
          </span>
          <div className="row" style={{ gap: 8 }}>
            <Link href={`/plan/${id}/edit`} className="btn btn-sm">Edit block</Link>
            <form action={duplicateMesocycleAction}>
              <input type="hidden" name="blockId" value={id} />
              <button type="submit" className="btn btn-sm">Duplicate block</button>
            </form>
          </div>
        </div>
      </div>

      <div className="weeks" style={{ gridTemplateColumns: `repeat(${Number(meso.weeks)}, minmax(0, 1fr))` }} role="list" aria-label="Weekly targets">
        {weekRows.map((w) => (
          <div key={w.week} className="week-cell" data-state={w.deload ? 'deload' : undefined} role="listitem">
            <div className="wk-k">Week {String(w.week).padStart(2, '0')}</div>
            <div className="wk-v">{w.deload ? 'DL' : `RIR ${w.rir ?? '—'}`}</div>
            <div className="hint" style={{ marginTop: 4 }}>{w.deload ? 'Load −5%' : 'Working week'}</div>
          </div>
        ))}
      </div>

      <div className="split" style={{ marginTop: 36 }}>
        <section aria-labelledby="program-title">
          <div className="sec-head">
            <h2 id="program-title" className="sec-title">Program</h2>
            <span className="sec-meta">{days.length} sessions / week</span>
          </div>
          {days.map((d, di) => {
            const list = byDay.get(d.id) ?? [];
            return (
              <div key={d.id} style={{ marginTop: di === 0 ? 16 : 30 }}>
                <div className="row-between" style={{ marginBottom: 8 }}>
                  <div className="row" style={{ gap: 10 }}>
                    <span className="mono dim" style={{ fontSize: 10 }}>{String(di + 1).padStart(2, '0')}</span>
                    <span className="panel-title">{d.name}</span>
                  </div>
                  <span className="eyebrow">{list.length} lifts</span>
                </div>
                <div className="tbl-wrap">
                  <table className="tbl">
                    <thead>
                      <tr>
                        <th>Exercise</th>
                        <th className="num">Sets × reps</th>
                        <th className="num">Load</th>
                        <th className="num">Step</th>
                        <th className="num">RIR / wk</th>
                      </tr>
                    </thead>
                    <tbody>
                      {list.map((rx) => (
                        <tr key={rx.id}>
                          <td>
                            <div className="cell-title">{rx.exercise_name}</div>
                            <div className="cell-sub">{rx.primary_muscles.map(muscleLabel).join(' / ')}</div>
                          </td>
                          <td className="num mono">{rx.sets} × {rx.rep_min}–{rx.rep_max}</td>
                          <td className="num mono">{fmtWeight(rx.load_kg, unit)}</td>
                          <td className="num mono dim">+{fmtWeight(rx.step_kg, unit)}</td>
                          <td className="num mono">{rx.rir_by_week.join('/')} + DL</td>
                        </tr>
                      ))}
                      {list.length === 0 && (
                        <tr>
                          <td colSpan={5} className="dim" style={{ padding: 18, textAlign: 'center' }}>
                            No exercises prescribed.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })}
        </section>

        <aside>
          <div className="sec-head">
            <h2 className="sec-title">Weekly volume</h2>
            <span className="sec-meta">Hard sets / muscle</span>
          </div>
          {volume.length === 0 ? (
            <p className="hint" style={{ marginTop: 12 }}>No volume data yet.</p>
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
                Landmarks are individual. {MEV} sets is a common floor (MEV), 10–20 a
                productive range (MAV), {MRV}+ approaches MRV for most muscles. Amber
                marks planned volume above MRV.
              </p>
            </div>
          )}

          <div className="panel" style={{ marginTop: 30 }}>
            <div className="panel-head">
              <h2 className="panel-title">Activate plan</h2>
              <span className="panel-sub">One active block</span>
            </div>
            <div className="panel-body">
              <p className="hint" style={{ marginBottom: 14 }}>
                Activating this block puts its next workout on Today. Any other
                active block is retired.
              </p>
              <ActivatePlanForm mesocycleId={id} />
              {assignments.length > 0 && (
                <div style={{ marginTop: 18, borderTop: '1px solid var(--line)', paddingTop: 14 }}>
                  <div className="eyebrow" style={{ marginBottom: 8 }}>History</div>
                  <div className="stack-sm">
                    {assignments.map((a) => (
                      <div key={a.id} className="row-between" style={{ fontSize: 13 }}>
                        <span className="mono">{fmtDate(a.start_date)}</span>
                        {a.active ? <span className="chip chip-volt">Active</span> : <span className="chip">Retired</span>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>
      </div>
    </AppShell>
  );
}

