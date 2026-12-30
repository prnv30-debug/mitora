'use client';

import { useState, useTransition } from 'react';
import { fmtWeight, fmtWeightValue, roundForInput, toKg, type WeightUnit } from '@/lib/format';
import { queuePendingLog } from '@/lib/offline-queue';

export type SetState = { weightKg: number; reps: number; rir: number; done: boolean };

export function SetRow({
  sessionId, prescriptionId, sessionExerciseId, exerciseId, exerciseName, setIndex, initial, prev, restSec, disabled, logId, unit, onLogged,
}: {
  sessionId: string; prescriptionId?: string; sessionExerciseId?: string; exerciseId: string; exerciseName: string;
  setIndex: number; initial: SetState; prev?: SetState; restSec: number; disabled: boolean; logId?: string;
  unit: WeightUnit;
  onLogged?: (state: SetState) => void;
}) {
  const targetKey = sessionExerciseId ?? prescriptionId ?? '';
  const [weight, setWeight] = useState(() => String(roundForInput(initial.weightKg, unit)));
  const [reps, setReps] = useState(String(initial.reps));
  const [rir, setRir] = useState(String(initial.rir));
  const [done, setDone] = useState(initial.done);
  const [offline, setOffline] = useState(false);
  const [savedLogId, setSavedLogId] = useState<string | undefined>(logId);
  const [pr, setPr] = useState(false);
  const [saving, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const maxWeight = unit === 'lb' ? 2205 : 1000;

  function save() {
    if (done || disabled) return;
    setErr(null);
    const weightKg = Math.round(toKg(Number(weight), unit) * 100) / 100;
    const payload = sessionExerciseId
      ? { sessionId, sessionExerciseId, exerciseId, setIndex, weightKg, reps: Number(reps), rir: Number(rir) }
      : { sessionId, prescriptionId, exerciseId, setIndex, weightKg, reps: Number(reps), rir: Number(rir) };
    const detail = { sessionExerciseId, weightKg, reps: Number(reps) };
    start(async () => {
      try {
        const res = await fetch('/api/log-set', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        });
        const data = await res.json() as { ok?: boolean; error?: string; pr?: boolean; e1rm?: number; logId?: string };
        if (!res.ok || !data.ok) {
          setErr(data.error ?? 'Could not save this set.');
          return;
        }
        setDone(true);
        if (data.logId) setSavedLogId(data.logId);
        onLogged?.({ weightKg, reps: Number(reps), rir: Number(rir), done: true });
        if (data.pr) {
          setPr(true);
          window.dispatchEvent(new CustomEvent('mitora:pr', {
            detail: { exercise: exerciseName, e1rm: data.e1rm ?? 0 },
          }));
        }
        window.dispatchEvent(new CustomEvent('mitora:set-logged', { detail }));
        window.dispatchEvent(new CustomEvent('mitora:rest', { detail: { seconds: restSec } }));
      } catch {
        // Keep the set on this device and send it when the network returns.
        try {
          queuePendingLog(payload);
        } catch {
          setErr('Network error — set not saved.');
          return;
        }
        setDone(true);
        setOffline(true);
        onLogged?.({ weightKg, reps: Number(reps), rir: Number(rir), done: true });
        window.dispatchEvent(new CustomEvent('mitora:set-logged', { detail }));
        window.dispatchEvent(new CustomEvent('mitora:rest', { detail: { seconds: restSec } }));
      }
    });
  }

  function undo() {
    if (!done || disabled || saving) return;
    const id = savedLogId;
    if (!id) return;
    setErr(null);
    start(async () => {
      try {
        const res = await fetch('/api/log-set', {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ logId: id }),
        });
        const data = await res.json() as { ok?: boolean; error?: string };
        if (!res.ok || !data.ok) {
          setErr(data.error ?? 'Could not undo this set.');
          return;
        }
        setDone(false);
        setPr(false);
        setSavedLogId(undefined);
        setOffline(false);
        const weightKg = Math.round(toKg(Number(weight), unit) * 100) / 100;
        window.dispatchEvent(new CustomEvent('mitora:set-unlogged', {
          detail: { sessionExerciseId, weightKg, reps: Number(reps) },
        }));
      } catch {
        setErr('Network error — set not undone.');
      }
    });
  }

  return (
    <>
    <tr data-done={done}>
      <td>
        <span className="set-no">{String(setIndex + 1).padStart(2, '0')}</span>
        {pr && <span className="chip chip-volt" style={{ marginTop: 3, height: 14, fontSize: 7, padding: '0 4px' }}>PR</span>}
      </td>
      <td>
        <span className="set-prev">
          {prev ? `${fmtWeight(prev.weightKg, unit)} × ${prev.reps} @ ${prev.rir}` : '—'}
        </span>
      </td>
      <td>
        <label className="sr-only" htmlFor={`w-${targetKey}-${setIndex}`}>Weight in {unit === 'kg' ? 'kilograms' : 'pounds'}</label>
        <input
          id={`w-${targetKey}-${setIndex}`}
          className="set-inp"
          type="number"
          inputMode="decimal"
          min={0}
          max={maxWeight}
          step={0.5}
          value={weight}
          onChange={(e) => setWeight(e.target.value)}
          disabled={done || disabled || saving}
        />
      </td>
      <td>
        <label className="sr-only" htmlFor={`r-${targetKey}-${setIndex}`}>Repetitions</label>
        <input
          id={`r-${targetKey}-${setIndex}`}
          className="set-inp"
          type="number"
          inputMode="numeric"
          min={1}
          max={100}
          value={reps}
          onChange={(e) => setReps(e.target.value)}
          disabled={done || disabled || saving}
        />
      </td>
      <td>
        <label className="sr-only" htmlFor={`rir-${targetKey}-${setIndex}`}>Reps in reserve</label>
        <input
          id={`rir-${targetKey}-${setIndex}`}
          className="set-inp"
          type="number"
          inputMode="numeric"
          min={0}
          max={5}
          step={1}
          value={rir}
          onChange={(e) => setRir(e.target.value)}
          disabled={done || disabled || saving}
        />
      </td>
      <td>
        <button
          type="button"
          className="set-check"
          data-done={done}
          onClick={done ? undo : save}
          disabled={disabled || saving || (done && !savedLogId)}
          aria-label={done ? `Undo set ${setIndex + 1}` : `Log set ${setIndex + 1}`}
          title={done ? 'Undo set' : 'Log set'}
        >
          {saving ? (
            <span className="mono" style={{ fontSize: 8 }}>…</span>
          ) : (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" aria-hidden="true">
              <path d="m4 12.5 5 5L20 6.5" />
            </svg>
          )}
        </button>
      </td>
    </tr>
    {offline && (
      <tr>
        <td colSpan={6} role="status" style={{ paddingTop: 0, color: 'var(--dim)', fontSize: 10 }}>
          Saved offline at {fmtWeightValue(toKg(Number(weight), unit), unit)} {unit} — will sync when you reconnect.
        </td>
      </tr>
    )}
    {err && (
      <tr>
        <td colSpan={6} role="alert" style={{ paddingTop: 0, color: 'var(--danger)', fontSize: 10 }}>
          {err}
        </td>
      </tr>
    )}
    </>
  );
}
