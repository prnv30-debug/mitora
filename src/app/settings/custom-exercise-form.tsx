'use client';

import { useActionState } from 'react';
import { createCustomExerciseAction, type ActionState } from '@/lib/actions';
import { muscleLabel } from '@/lib/format';

const MUSCLES = [
  'chest', 'back', 'quads', 'hamstrings', 'glutes', 'calves',
  'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'forearms', 'abs',
];
const EQUIPMENT = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'other'];

export function CustomExerciseForm() {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(createCustomExerciseAction, {});

  return (
    <form action={formAction} className="stack" style={{ marginTop: 14 }}>
      <div className="form-row">
        <div className="field">
          <label className="label" htmlFor="custom-ex-name">Exercise name</label>
          <input id="custom-ex-name" name="name" className="inp" required minLength={2} maxLength={80} placeholder="e.g. Landmine Press" />
        </div>
        <div className="field">
          <label className="label" htmlFor="custom-ex-muscle">Primary muscle</label>
          <select id="custom-ex-muscle" name="muscle" className="inp" defaultValue="chest">
            {MUSCLES.map((m) => <option key={m} value={m}>{muscleLabel(m)}</option>)}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="custom-ex-equipment">Equipment</label>
          <select id="custom-ex-equipment" name="equipment" className="inp" defaultValue="barbell">
            {EQUIPMENT.map((e) => <option key={e} value={e}>{e[0]!.toUpperCase() + e.slice(1)}</option>)}
          </select>
        </div>
      </div>
      <div className="row" style={{ alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? 'Adding…' : 'Add exercise'}
        </button>
        {state.message && <span className="hint" role="status">{state.message}</span>}
        {state.error && <span className="hint" role="alert" style={{ color: 'var(--danger)' }}>{state.error}</span>}
      </div>
    </form>
  );
}
