'use client';

import { useActionState } from 'react';
import { assignMesocycleAction, type ActionState } from '@/lib/actions';

export function AthleteAssignForm({
  athleteId,
  blocks,
  currentBlockId,
}: {
  athleteId: string;
  blocks: Array<{ id: string; name: string }>;
  currentBlockId?: string;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(assignMesocycleAction, {});
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form action={formAction} className="form">
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      {state.ok && <div className="banner-ok" role="status">Assigned. Previous active block retired.</div>}
      <input type="hidden" name="athleteId" value={athleteId} />
      <div className="field">
        <label className="label" htmlFor="athlete-assign-block">Block</label>
        <select className="select" id="athlete-assign-block" name="mesocycleId" required defaultValue="">
          <option value="" disabled>Select a block</option>
          {blocks.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}{b.id === currentBlockId ? ' (current)' : ''}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="label" htmlFor="athlete-assign-start">Start date</label>
        <input
          className="inp"
          id="athlete-assign-start"
          name="startDate"
          type="date"
          defaultValue={today}
          required
        />
      </div>
      <button type="submit" className="btn btn-primary btn-block" disabled={pending || blocks.length === 0}>
        {pending ? 'Assigning…' : 'Assign block'}
      </button>
    </form>
  );
}
