'use client';

import { useState, useTransition } from 'react';
import { fmtKg } from '@/lib/format';

export type SetState = { weightKg: number; reps: number; rir: number; done: boolean };

export function SetRow({
  sessionId, prescriptionId, exerciseId, exerciseName, setIndex, initial, prev, restSec, disabled, logId,
}: {
  sessionId: string; prescriptionId: string; exerciseId: string; exerciseName: string;
  setIndex: number; initial: SetState; prev?: SetState; restSec: number; disabled: boolean; logId?: string;
}) {
  const [weight, setWeight] = useState(String(initial.weightKg));
  const [reps, setReps] = useState(String(initial.reps));
  const [rir, setRir] = useState(String(initial.rir));
  const [done, setDone] = useState(initial.done);
  const [savedLogId, setSavedLogId] = useState<string | undefined>(logId);
  const [pr, setPr] = useState(false);
  const [saving, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  function save() {
    if (done || disabled) return;
    setErr(null);
    start(async () => {
      try {
        const res = await fetch('/api/log-set', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            sessionId, prescriptionId, exerciseId, setIndex,
            weightKg: Number(weight),
            reps: Number(reps),
            rir: Number(rir),
          }),
        });
        const data = await res.json() as { ok?: boolean; error?: string; pr?: boolean; e1rm?: number; logId?: string };
        if (!res.ok || !data.ok) {
          setErr(data.error ?? 'Could not save this set.');
          return;
        }
        setDone(true);
        if (data.logId) setSavedLogId(data.logId);
        if (data.pr) {
          setPr(true);
          window.dispatchEvent(new CustomEvent('mitora:pr', {
            detail: { exercise: exerciseName, e1rm: data.e1rm ?? 0 },
          }));
        }
        window.dispatchEvent(new CustomEvent('mitora:set-logged'));
        window.dispatchEvent(new CustomEvent('mitora:rest', { detail: { seconds: restSec } }));
      } catch {
        setErr('Network error — set not saved.');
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
        window.dispatchEvent(new CustomEvent('mitora:set-unlogged'));
      } catch {
        setErr('Network error — set not undone.');
      }
    });
  }

  return (
    <tr data-done={done}>
      <td>
        <span className="set-no">{String(setIndex + 1).padStart(2, '0')}</span>
        {pr && <span className="chip chip-volt" style={{ marginTop: 3, height: 14, fontSize: 7, padding: '0 4px' }}>PR</span>}
        {err && <span className="sr-only" role="alert">{err}</span>}
      </td>
      <td>
        <span className="set-prev">
          {prev ? `${fmtKg(prev.weightKg)} × ${prev.reps} @ ${prev.rir}` : '—'}
        </span>
      </td>
      <td>
        <label className="sr-only" htmlFor={`w-${prescriptionId}-${setIndex}`}>Weight in kilograms</label>
        <input
          id={`w-${prescriptionId}-${setIndex}`}
          className="set-inp"
          type="number"
          inputMode="decimal"
          min={0}
          max={1000}
          step={0.5}
          value={weight}
          onChange={(e) => setWeight(e.target.value)}
          disabled={done || disabled || saving}
        />
      </td>
      <td>
        <label className="sr-only" htmlFor={`r-${prescriptionId}-${setIndex}`}>Repetitions</label>
        <input
          id={`r-${prescriptionId}-${setIndex}`}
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
        <label className="sr-only" htmlFor={`rir-${prescriptionId}-${setIndex}`}>Reps in reserve</label>
        <input
          id={`rir-${prescriptionId}-${setIndex}`}
          className="set-inp"
          type="number"
          inputMode="numeric"
          min={0}
          max={10}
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
  );
}
