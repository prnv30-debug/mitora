'use client';

import { useActionState } from 'react';
import { logBodyWeightAction, type ActionState } from '@/lib/actions';
import type { WeightUnit } from '@/lib/format';

export function BodyWeightForm({ unit, today }: { unit: WeightUnit; today: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(logBodyWeightAction, {});

  return (
    <form action={formAction} className="row" style={{ flexWrap: 'wrap', gap: 10, alignItems: 'flex-end', marginTop: 14 }}>
      <input type="hidden" name="weightUnit" value={unit} />
      <div className="field" style={{ minWidth: 130 }}>
        <label className="label" htmlFor="body-weight">Weight ({unit})</label>
        <input
          id="body-weight"
          name="weight"
          className="inp"
          type="number"
          inputMode="decimal"
          min={unit === 'lb' ? 44 : 20}
          max={unit === 'lb' ? 1102 : 500}
          step={0.1}
          required
          placeholder={unit === 'lb' ? 'e.g. 176.4' : 'e.g. 80'}
        />
      </div>
      <div className="field" style={{ minWidth: 150 }}>
        <label className="label" htmlFor="body-weight-date">Date</label>
        <input id="body-weight-date" name="date" className="inp" type="date" defaultValue={today} max={today} required />
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Saving…' : 'Save weight'}
      </button>
      {state.message && <span className="hint" role="status">{state.message}</span>}
      {state.error && <span className="hint" role="alert" style={{ color: 'var(--danger)' }}>{state.error}</span>}
    </form>
  );
}
