'use client';

import { useActionState } from 'react';
import { setUnitAction, type ActionState } from '@/lib/actions';
import type { WeightUnit } from '@/lib/format';

export function UnitForm({ unit }: { unit: WeightUnit }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(setUnitAction, {});

  return (
    <form action={formAction} className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'flex-end', marginTop: 14 }}>
      <div className="field" style={{ minWidth: 180 }}>
        <label className="label" htmlFor="weight-unit">Weight unit</label>
        <select id="weight-unit" name="weightUnit" className="inp" defaultValue={unit}>
          <option value="kg">Kilograms (kg)</option>
          <option value="lb">Pounds (lb)</option>
        </select>
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Saving…' : 'Save unit'}
      </button>
      {state.message && <span className="hint" role="status">{state.message}</span>}
      {state.error && <span className="hint" role="alert" style={{ color: 'var(--danger)' }}>{state.error}</span>}
    </form>
  );
}
