'use client';

import { useEffect, useMemo, useState } from 'react';
import { removeWorkoutExerciseAction } from '@/lib/actions';
import { fmtWeight, muscleLabel, type WeightUnit } from '@/lib/format';
import { SetRow, type SetState } from './logger';
import { ExerciseNote } from './exercise-note';
import { PlateCalculator } from './plate-calculator';

export type FreeformLog = {
  id: string;
  set_index: number;
  weight_kg: number;
  reps: number;
  rir: number;
  completed: boolean;
};

export type PreviousSet = {
  set_index: number;
  weight_kg: number;
  reps: number;
  rir: number;
};

export function FreeformExercise({
  sessionId,
  sessionExerciseId,
  exerciseId,
  exerciseName,
  index,
  primary,
  secondary,
  equipment,
  logs,
  previous,
  disabled,
  unit,
  note,
}: {
  sessionId: string;
  sessionExerciseId: string;
  exerciseId: string;
  exerciseName: string;
  index: number;
  primary: string[];
  secondary: string[];
  equipment: string;
  logs: FreeformLog[];
  previous: PreviousSet[];
  disabled: boolean;
  unit: WeightUnit;
  note?: string;
}) {
  const logByIndex = useMemo(() => new Map(logs.map((l) => [l.set_index, l])), [logs]);
  const prevByIndex = useMemo(() => new Map(previous.map((p) => [p.set_index, p])), [previous]);
  const maxLoggedIndex = logs.reduce((max, l) => Math.max(max, l.set_index), -1);
  const [rowCount, setRowCount] = useState(() => (
    disabled ? maxLoggedIndex + 1 : Math.max(3, maxLoggedIndex + 2)
  ));
  const lastPrev = previous[previous.length - 1];
  const [doneCount, setDoneCount] = useState(() => logs.filter((l) => l.completed).length);
  useEffect(() => {
    function onChange(event: Event) {
      const detail = (event as CustomEvent<{ sessionExerciseId?: string }>).detail;
      if (!detail || detail.sessionExerciseId !== sessionExerciseId) return;
      if (event.type === 'mitora:set-logged') setDoneCount((c) => c + 1);
      else setDoneCount((c) => Math.max(0, c - 1));
    }
    window.addEventListener('mitora:set-logged', onChange);
    window.addEventListener('mitora:set-unlogged', onChange);
    return () => {
      window.removeEventListener('mitora:set-logged', onChange);
      window.removeEventListener('mitora:set-unlogged', onChange);
    };
  }, [sessionExerciseId]);
  const prevSummary = previous.length > 0
    ? previous.map((p) => `${fmtWeight(p.weight_kg, unit)}×${p.reps}@${p.rir}`).join(' · ')
    : 'First time';

  return (
    <section className="exercise-block" aria-labelledby={`ex-${sessionExerciseId}`}>
      <div className="ex-head">
        <div>
          <span className="ex-index">Movement {String(index + 1).padStart(2, '0')}</span>
          <h2 id={`ex-${sessionExerciseId}`} className="ex-name">{exerciseName}</h2>
          <div className="ex-meta">
            <span>{[...primary, ...secondary].map(muscleLabel).join(' / ') || 'Training'}</span>
            <span>{equipment}</span>
            <span>{doneCount} {doneCount === 1 ? 'set' : 'sets'} logged</span>
            <span>Prev <span className="hi">{prevSummary}</span></span>
          </div>
        </div>
        {!disabled && logs.length === 0 && (
          <form action={removeWorkoutExerciseAction}>
            <input type="hidden" name="sessionId" value={sessionId} />
            <input type="hidden" name="sessionExerciseId" value={sessionExerciseId} />
            <button type="submit" className="btn btn-sm btn-ghost">Remove</button>
          </form>
        )}
      </div>

      {(!disabled || logs.length > 0) && (
        <>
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
              {Array.from({ length: rowCount }, (_, i) => {
                const existing = logByIndex.get(i);
                const prev = prevByIndex.get(i) ?? lastPrev;
                return (
                  <SetRow
                    key={i}
                    sessionId={sessionId}
                    sessionExerciseId={sessionExerciseId}
                    exerciseId={exerciseId}
                    exerciseName={exerciseName}
                    setIndex={i}
                    restSec={120}
                    disabled={disabled}
                    unit={unit}
                    logId={existing?.id}
                    prev={prev ? { weightKg: prev.weight_kg, reps: prev.reps, rir: prev.rir, done: true } : undefined}
                    initial={{
                      weightKg: existing?.weight_kg ?? prev?.weight_kg ?? 0,
                      reps: existing?.reps ?? prev?.reps ?? 8,
                      rir: existing?.rir ?? prev?.rir ?? 2,
                      done: existing?.completed ?? false,
                    }}
                    onLogged={(state: SetState) => {
                      if (i === rowCount - 1 && state.done) setRowCount((c) => c + 1);
                    }}
                  />
                );
              })}
            </tbody>
          </table>
          {!disabled && (
            <div className="ex-actions">
              <button type="button" className="btn btn-sm" onClick={() => setRowCount((c) => c + 1)}>
                + Add set
              </button>
            </div>
          )}
        </>
      )}

      <PlateCalculator unit={unit} />
      <ExerciseNote exerciseId={exerciseId} note={note ?? ''} />
    </section>
  );
}
