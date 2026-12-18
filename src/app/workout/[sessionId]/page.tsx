import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import { getSession, getPrescriptionsForDay, getSetLogsForSession, getLastSessionSetsForPrescription } from '@/lib/queries';
import { finishSessionAction } from '@/lib/actions';
import { fmtKg, fmtDate } from '@/lib/format';
import { computeProgression, roundLoad } from '@/lib/engine/progression';
import { SetRow } from './logger';
import { RestTimer } from './rest-timer';
import { LiveCount } from './live-count';
import { PrToast } from './pr-toast';

const adviceText: Record<string, string> = {
  increase: 'All sets hit the top of the range at target RIR — add one step next exposure.',
  hold_reps: 'In range but short of the ceiling — hold the load and add reps next time.',
  hold: 'Missed the rep floor — hold this load for another exposure.',
  reduce: 'Two consecutive misses — the next exposure drops 5%.',
  deload: 'Deload week — drop 5% and keep RIR at 3–4.',
};

export default async function WorkoutPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const user = await requireUser();
  const { sessionId } = await params;
  const session = await getSession(sessionId);
  if (!session || session.athlete_id !== user.id) notFound();

  const [prescriptions, logs] = await Promise.all([
    getPrescriptionsForDay(session.day_id),
    getSetLogsForSession(session.id),
  ]);
  const logsByRx = new Map<string, typeof logs>();
  for (const l of logs) {
    const arr = logsByRx.get(l.prescription_id) ?? [];
    arr.push(l);
    logsByRx.set(l.prescription_id, arr);
  }

  const previousByRx = new Map(
    await Promise.all(
      prescriptions.map(async (p) => {
        const sets = await getLastSessionSetsForPrescription(p.id, user.id);
        return [p.id, sets.filter((l) => l.session_id !== session.id)] as const;
      }),
    ),
  );

  const totalSets = prescriptions.reduce((n, p) => n + p.sets, 0);
  const doneSets = logs.filter((l) => l.completed).length;
  const pct = totalSets > 0 ? Math.round((doneSets / totalSets) * 100) : 0;
  const isDone = session.status === 'done';

  return (
    <AppShell active="/today">
      <RestTimer />
      <PrToast />

      <div className="topline">
        <Link href="/today">← Today</Link>
        <span>{session.mesocycle_name} · W{String(session.week).padStart(2, '0')} · {fmtDate(session.date)}</span>
        <span>{isDone ? 'Filed' : 'Live session'}</span>
      </div>

      <header className="log-head">
        <div className="log-head-row">
          <div>
            <p className="eyebrow" style={{ marginBottom: 8 }}>
              {isDone ? 'Session filed' : 'Session in progress'}
            </p>
            <h1 className="log-title">{session.day_name}</h1>
            <div className="log-sub">
              <span><LiveCount initial={doneSets} total={totalSets} /> sets logged</span>
              <span>{prescriptions.length} movements</span>
              <span>{pct}% complete</span>
                {isDone && session.note ? <span>“{session.note}”</span> : null}
            </div>
          </div>
          <div className="log-progress">
            <div className="log-progress-meta">
              <span>Work done</span>
              <span>{doneSets} / {totalSets}</span>
            </div>
            <div className="meter" role="img" aria-label={`${pct}% of sets logged`}>
              <div className="meter-fill" style={{ width: `${pct}%` }} />
            </div>
          </div>
        </div>
      </header>

      {prescriptions.length === 0 && (
        <div className="empty" style={{ marginTop: 24 }}>
          <p className="empty-sub">This day has no prescriptions. Edit the block to add movements.</p>
        </div>
      )}

      {prescriptions.map((p, pi) => {
        const rxLogs = logsByRx.get(p.id) ?? [];
        const byIndex = new Map(rxLogs.map((l) => [l.set_index, l]));
        const last = previousByRx.get(p.id) ?? [];
        const lastByIndex = new Map(last.map((l) => [l.set_index, l]));
        const rirPlan = p.rir_by_week;
        const isDeload = session.week >= session.total_weeks;
        const weekIndex = Math.min(session.week - 1, Math.max(rirPlan.length - 1, 0));
        const targetRir = isDeload ? Math.max(4, rirPlan[weekIndex] ?? 2) : (rirPlan[weekIndex] ?? 2);
        const displayLoad = isDeload ? roundLoad(p.load_kg * 0.95) : p.load_kg;
        const decision = rxLogs.length > 0
          ? computeProgression({
              prescription: { repMin: p.rep_min, repMax: p.rep_max, rirByWeek: rirPlan, loadKg: p.load_kg, stepKg: p.step_kg },
              week: session.week,
              sets: rxLogs.map((l) => ({ weightKg: l.weight_kg, reps: l.reps, rir: l.rir, completed: l.completed })),
              previousSets: last.map((l) => ({ weightKg: l.weight_kg, reps: l.reps, rir: l.rir, completed: l.completed })),
            })
          : null;
        const prevSummary = last.length > 0
          ? last.map((l) => `${fmtKg(l.weight_kg)}×${l.reps}@${l.rir}`).join(' · ')
          : 'First exposure';

        return (
          <section key={p.id} className="exercise-block" aria-labelledby={`ex-${p.id}`}>
            <div className="ex-head">
              <div>
                <span className="ex-index">Movement {String(pi + 1).padStart(2, '0')}</span>
                <h2 id={`ex-${p.id}`} className="ex-name">{p.exercise_name}</h2>
                <div className="ex-meta">
                  <span>{p.sets} × {p.rep_min}–{p.rep_max}</span>
                  <span>Load <span className="hi">{fmtKg(displayLoad)} kg</span>{isDeload ? ' · −5%' : ''}</span>
                  <span>Rest {Math.round(p.rest_sec / 60)} min</span>
                  <span>Prev <span className="hi">{prevSummary}</span></span>
                </div>
              </div>
              <div className={`ex-target${isDeload ? ' deload' : ''}`}>
                {isDeload ? 'Deload' : 'Target'}
                <strong>RIR {targetRir}</strong>
              </div>
            </div>

            <table className="set-grid">
              <colgroup>
                <col style={{ width: 52 }} />
                <col style={{ width: 150 }} />
                <col style={{ width: 90 }} />
                <col style={{ width: 74 }} />
                <col style={{ width: 64 }} />
                <col style={{ width: 48 }} />
              </colgroup>
              <thead>
                <tr>
                  <th>Set</th>
                  <th>Previous</th>
                  <th>Weight kg</th>
                  <th>Reps</th>
                  <th>RIR</th>
                  <th><span className="sr-only">Log set</span></th>
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: p.sets }, (_, i) => {
                  const existing = byIndex.get(i);
                  const prev = lastByIndex.get(i);
                  return (
                    <SetRow
                      key={i}
                      sessionId={session.id}
                      prescriptionId={p.id}
                      exerciseId={p.exercise_id}
                      exerciseName={p.exercise_name}
                      setIndex={i}
                      restSec={p.rest_sec}
                      disabled={isDone}
                      logId={existing?.id}
                      prev={prev ? { weightKg: prev.weight_kg, reps: prev.reps, rir: prev.rir, done: prev.completed } : undefined}
                      initial={{
                        weightKg: existing?.weight_kg ?? prev?.weight_kg ?? displayLoad,
                        reps: existing?.reps ?? prev?.reps ?? p.rep_max,
                        rir: existing?.rir ?? targetRir,
                        done: existing?.completed ?? false,
                      }}
                    />
                  );
                })}
              </tbody>
            </table>

            {decision && (
              <p className="ex-advice" data-action={decision.action}>
                Next exposure — {adviceText[decision.action] ?? decision.reason}
              </p>
            )}
            {p.notes && (
              <div className="ex-notes">
                <span className="tag">Note</span>
                <span>{p.notes}</span>
              </div>
            )}
          </section>
        );
      })}

      <div className="finish-bar">
        <div className="finish-meta">
          <LiveCount initial={doneSets} total={totalSets} suffix="sets" /> · <strong>{pct}%</strong> complete
        </div>
        {!isDone ? (
          <form action={finishSessionAction} className="finish-form">
            <input type="hidden" name="sessionId" value={session.id} />
            <label className="sr-only" htmlFor="note">Session note</label>
            <input id="note" name="note" className="inp" placeholder="Session note — optional" maxLength={200} />
            <button type="submit" className="btn btn-primary">Finish session</button>
          </form>
        ) : (
          <Link href="/today" className="btn btn-primary">Back to today</Link>
        )}
      </div>
    </AppShell>
  );
}
