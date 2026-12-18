'use client';

import { useActionState } from 'react';
import { assignMesocycleAction, type ActionState } from '@/lib/actions';

export function AssignForm({
  mesocycleId,
  members,
}: {
  mesocycleId: string;
  members: Array<{ id: string; name: string; email: string; role: string }>;
}) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(assignMesocycleAction, {});
  const today = new Date().toISOString().slice(0, 10);
  return (
    <form action={formAction} className="form">
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      {state.ok && <div className="banner-ok" role="status">Assigned. Previous active block retired.</div>}
      <input type="hidden" name="mesocycleId" value={mesocycleId} />
      <div className="field">
        <label className="label" htmlFor="athleteId">Athlete</label>
        <select className="select" id="athleteId" name="athleteId" required defaultValue="">
          <option value="" disabled>Select a member</option>
          {members.map((m) => (
            <option key={m.id} value={m.id}>{m.name} ({m.role})</option>
          ))}
        </select>
      </div>
      <div className="field">
        <label className="label" htmlFor="startDate">Start date</label>
        <input className="inp" id="startDate" name="startDate" type="date" defaultValue={today} required />
      </div>
      <button type="submit" className="btn btn-primary btn-block" disabled={pending || members.length === 0}>
        {pending ? 'Assigning…' : 'Assign mesocycle'}
      </button>
    </form>
  );
}
