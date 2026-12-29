'use client';

import { useActionState } from 'react';
import { activatePlanAction, type ActionState } from '@/lib/actions';

export function ActivatePlanForm({ mesocycleId }: { mesocycleId: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(activatePlanAction, {});
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form action={formAction} className="form">
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      {state.ok && <div className="banner-ok" role="status">Plan activated. Previous active block retired.</div>}
      <input type="hidden" name="mesocycleId" value={mesocycleId} />
      <div className="field">
        <label className="label" htmlFor="startDate">Start date</label>
        <input className="inp" id="startDate" name="startDate" type="date" defaultValue={today} required />
      </div>
      <button type="submit" className="btn btn-primary btn-block" disabled={pending}>
        {pending ? 'Activating…' : 'Activate plan'}
      </button>
    </form>
  );
}
