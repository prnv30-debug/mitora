import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import {
  getSession,
  getPrescriptionsForDay,
  getSetLogsForSession,
  getLastSessionSetsForPrescriptions,
  getSessionExercises,
  getLastDoneSetsForExercises,
  getUserExercises,
  getExerciseNotes,
  type SetLogRow,
} from '@/lib/queries';
import { finishSessionAction, repeatWorkoutAction } from '@/lib/actions';
import { fmtWeight, fmtDate } from '@/lib/format';
import { computeProgression, roundLoad } from '@/lib/engine/progression';
import { SetRow } from './logger';
import { RestTimer } from './rest-timer';
import { LiveCount, LiveSetCount, LiveVolume } from './live-count';
import { PrToast } from './pr-toast';
import { ExercisePicker } from './exercise-picker';
import { FreeformExercise } from './freeform-logger';
import { DiscardWorkoutButton } from './discard-button';
import { ExerciseNote } from './exercise-note';
import { PlateCalculator } from './plate-calculator';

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

  if (!session.day_id) {
    const [exercises, logs, allExercises] = await Promise.all([
      getSessionExercises(session.id),
      getSetLogsForSession(session.id),
      getUserExercises(user.id),
    ]);
    const unit = user.weightUnit;
    const notes = await getExerciseNotes(user.id, exercises.map((ex) => ex.exercise_id));
    const logsByExercise = new Map<string, SetLogRow[]>();
    for (const log of logs) {
      if (!log.session_exercise_id) continue;
      const list = logsByExercise.get(log.session_exercise_id) ?? [];
      list.push(log);
      logsByExercise.set(log.session_exercise_id, list);
    }
    const previousByExercise = await getLastDoneSetsForExercises(
      user.id,
      exercises.map((ex) => ex.exercise_id),
      session.id,
    );
    const doneSets = logs.filter((l) => l.completed).length;
    const totalVolume = logs
      .filter((l) => l.completed)
      .reduce((sum, l) => sum + l.weight_kg * l.reps, 0);
    const isDone = session.status === 'done';
    const isSkipped = session.status === 'skipped';
    const readOnly = session.status !== 'in_progress';

    return (
      <AppShell active="/today">
        <RestTimer />
        <PrToast unit={unit} />

        <div className="topline">
          <Link href="/today">← Today</Link>
          <span>Workout · {fmtDate(session.date)}</span>
          <span>{isDone ? 'Filed' : isSkipped ? 'Skipped' : 'Live workout'}</span>
        </div>

        <header className="log-head">
          <div className="log-head-row">
            <div>
              <p className="eyebrow" style={{ marginBottom: 8 }}>
                {isDone ? 'Workout filed' : isSkipped ? 'Workout skipped' : 'Quick workout · in progress'}
              </p>
              <h1 className="log-title">Workout</h1>
              <div className="log-sub">
                <span><LiveSetCount initial={doneSets} /> logged</span>
                <span>{exercises.length} {exercises.length === 1 ? 'exercise' : 'exercises'}</span>
                <span><LiveVolume initial={totalVolume} unit={unit} /> volume</span>
                {isDone && session.note ? <span>“{session.note}”</span> : null}
              </div>
            </div>
            {!readOnly && (
              <div className="log-progress">
                <div className="log-progress-meta">
                  <span>Logged work</span>
                  <span>{doneSets} {doneSets === 1 ? 'set' : 'sets'}</span>
                </div>
                <div className="meter" role="img" aria-label={`${doneSets} sets logged`}>
                  <div className="meter-fill" style={{ width: doneSets > 0 ? '100%' : '0%' }} />
                </div>
              </div>
            )}
          </div>
        </header>

        {exercises.map((ex, index) => {
          const exLogs = logsByExercise.get(ex.id) ?? [];
          const previous = previousByExercise.get(ex.exercise_id) ?? [];
          return (
            <FreeformExercise
              key={ex.id}
              sessionId={session.id}
              sessionExerciseId={ex.id}
              exerciseId={ex.exercise_id}
              exerciseName={ex.exercise_name}
              index={index}
              primary={ex.primary_muscles}
              secondary={ex.secondary_muscles}
              equipment={ex.equipment}
              logs={exLogs.map((l) => ({
                id: l.id,
                set_index: l.set_index,
                weight_kg: l.weight_kg,
                reps: l.reps,
                rir: l.rir,
                completed: l.completed,
              }))}
              previous={previous.map((p) => ({
                set_index: p.set_index,
                weight_kg: p.weight_kg,
                reps: p.reps,
                rir: p.rir,
              }))}
              disabled={readOnly}
              unit={unit}
              note={notes.get(ex.exercise_id)}
            />
          );
        })}

        {!readOnly && (
          <section className="sec" aria-labelledby="exercise-picker-title">
            <div className="sec-head">
              <h2 id="exercise-picker-title" className="sec-title">
                {exercises.length > 0 ? 'Add another exercise' : 'Pick exercises'}
              </h2>
              <span className="sec-meta">Full library · {allExercises.length} exercises</span>
            </div>
            <ExercisePicker
              sessionId={session.id}
              exercises={allExercises.map((e) => ({
                id: e.id,
                name: e.name,
                primary: e.primary,
                secondary: e.secondary,
                equipment: e.equipment,
              }))}
              addedIds={exercises.map((e) => e.exercise_id)}
            />
          </section>
        )}

        {readOnly ? (
          <div className="finish-bar">
            <div className="finish-meta">
              {isDone ? 'Filed' : 'Skipped'} · <LiveSetCount initial={doneSets} /> · <LiveVolume initial={totalVolume} unit={unit} /> volume
            </div>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <form action={repeatWorkoutAction}>
                <input type="hidden" name="sessionId" value={session.id} />
                <button type="submit" className="btn">Repeat workout</button>
              </form>
              <Link href="/progress" className="btn">View progress</Link>
              <Link href="/today" className="btn btn-primary">Back to today</Link>
            </div>
          </div>
        ) : (
          <div className="finish-bar">
            <div className="finish-meta">
              <LiveSetCount initial={doneSets} /> · <LiveVolume initial={totalVolume} unit={unit} /> volume
            </div>
            <div className="row" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
              <DiscardWorkoutButton sessionId={session.id} />
              {doneSets > 0 ? (
                <form action={finishSessionAction} className="finish-form">
                  <input type="hidden" name="sessionId" value={session.id} />
                  <label className="sr-only" htmlFor="note">Workout note</label>
                  <input id="note" name="note" className="inp" placeholder="Workout note — optional" maxLength={200} />
                  <button type="submit" className="btn btn-primary">Finish workout</button>
                </form>
              ) : (
                <span className="hint">Log at least one set to finish.</span>
              )}
            </div>
          </div>
        )}
      </AppShell>
    );
  }

  const [prescriptions, logs] = await Promise.all([
    getPrescriptionsForDay(session.day_id, session.assignment_id),
    getSetLogsForSession(session.id),
  ]);
  const logsByRx = new Map<string, typeof logs>();
  for (const l of logs) {
    if (!l.prescription_id) continue;
    const arr = logsByRx.get(l.prescription_id) ?? [];
    arr.push(l);
    logsByRx.set(l.prescription_id, arr);
  }

  const previousByRx = await getLastSessionSetsForPrescriptions(
    user.id,
    prescriptions.map((p) => p.id),
    session.id,
  );
  const unit = user.weightUnit;
  const notes = await getExerciseNotes(user.id, [...new Set(prescriptions.map((p) => p.exercise_id))]);

  const week = session.week ?? 1;
  const totalWeeks = session.total_weeks ?? 1;
  const totalSets = prescriptions.reduce((n, p) => n + p.sets, 0);
  const doneSets = logs.filter((l) => l.completed).length;
  const pct = totalSets > 0 ? Math.round((doneSets / totalSets) * 100) : 0;
  const isDone = session.status === 'done';
  const isSkipped = session.status === 'skipped';
  const readOnly = session.status !== 'in_progress';

  return (
    <AppShell active="/today">
      <RestTimer />
      <PrToast unit={unit} />

      <div className="topline">
        <Link href="/today">← Today</Link>
        <span>{session.mesocycle_name} · W{String(week).padStart(2, '0')} · {fmtDate(session.date)}</span>
        <span>{isDone ? 'Filed' : isSkipped ? 'Skipped' : 'Live session'}</span>
      </div>

      <header className="log-head">
        <div className="log-head-row">
          <div>
            <p className="eyebrow" style={{ marginBottom: 8 }}>
              {isDone ? 'Session filed' : isSkipped ? 'Session skipped' : 'Session in progress'}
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
        const isDeload = week >= totalWeeks;
        const weekIndex = Math.min(week - 1, Math.max(rirPlan.length - 1, 0));
        const targetRir = rirPlan[weekIndex] ?? 2;
        const targetRirLabel = isDeload ? '3–4' : String(targetRir);
        const initialRir = isDeload ? 4 : targetRir;
        const displayLoad = isDeload ? roundLoad(p.load_kg * 0.95) : p.load_kg;
        const decision = rxLogs.length > 0
          ? computeProgression({
              prescription: { repMin: p.rep_min, repMax: p.rep_max, rirByWeek: rirPlan, loadKg: p.load_kg, stepKg: p.step_kg },
              week,
              sets: rxLogs.map((l) => ({ weightKg: l.weight_kg, reps: l.reps, rir: l.rir, completed: l.completed })),
              previousSets: last.map((l) => ({ weightKg: l.weight_kg, reps: l.reps, rir: l.rir, completed: l.completed })),
            })
          : null;
        const prevSummary = last.length > 0
          ? last.map((l) => `${fmtWeight(l.weight_kg, unit)}×${l.reps}@${l.rir}`).join(' · ')
          : 'First exposure';

        return (
          <section key={p.id} className="exercise-block" aria-labelledby={`ex-${p.id}`}>
            <div className="ex-head">
              <div>
                <span className="ex-index">Movement {String(pi + 1).padStart(2, '0')}</span>
                <h2 id={`ex-${p.id}`} className="ex-name">{p.exercise_name}</h2>
                <div className="ex-meta">
                  <span>{p.sets} × {p.rep_min}–{p.rep_max}</span>
                  <span>Load <span className="hi">{fmtWeight(displayLoad, unit)}</span>{isDeload ? ' · −5%' : ''}</span>
                  <span>Rest {Math.round(p.rest_sec / 60)} min</span>
                  <span>Prev <span className="hi">{prevSummary}</span></span>
                </div>
              </div>
              <div className={`ex-target${isDeload ? ' deload' : ''}`}>
                {isDeload ? 'Deload' : 'Target'}
                <strong>RIR {targetRirLabel}</strong>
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
                  <th>Weight {unit}</th>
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
                      disabled={readOnly}
                      unit={unit}
                      logId={existing?.id}
                      prev={prev ? { weightKg: prev.weight_kg, reps: prev.reps, rir: prev.rir, done: prev.completed } : undefined}
                      initial={{
                        weightKg: existing?.weight_kg ?? prev?.weight_kg ?? displayLoad,
                        reps: existing?.reps ?? prev?.reps ?? p.rep_max,
                        rir: existing?.rir ?? initialRir,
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

            <PlateCalculator unit={unit} />
            <ExerciseNote exerciseId={p.exercise_id} note={notes.get(p.exercise_id) ?? ''} />
          </section>
        );
      })}

      <div className="finish-bar">
        <div className="finish-meta">
          <LiveCount initial={doneSets} total={totalSets} suffix="sets" /> · <strong>{pct}%</strong> complete
        </div>
        {!readOnly ? (
          <form action={finishSessionAction} className="finish-form">
            <input type="hidden" name="sessionId" value={session.id} />
            <label className="sr-only" htmlFor="note">Session note</label>
            <input id="note" name="note" className="inp" placeholder="Session note — optional" maxLength={200} />
            <button type="submit" className="btn btn-primary">Finish session</button>
          </form>
        ) : (
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <form action={repeatWorkoutAction}>
              <input type="hidden" name="sessionId" value={session.id} />
              <button type="submit" className="btn">Repeat workout</button>
            </form>
            <Link href="/today" className="btn btn-primary">Back to today</Link>
          </div>
        )}
      </div>
    </AppShell>
  );
}
