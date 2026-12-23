'use client';

import { useActionState } from 'react';
import { renameMesocycleAction, type ActionState } from '@/lib/actions';

export function RenameBlockForm({ blockId, initialName }: { blockId: string; initialName: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(renameMesocycleAction, {});
  return (
    <form action={formAction} className="form">
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      {state.ok && <div className="banner-ok" role="status">Block renamed.</div>}
      <input type="hidden" name="blockId" value={blockId} />
      <div className="field">
        <label className="label" htmlFor={`rename-${blockId}`}>Block name</label>
        <input
          id={`rename-${blockId}`}
          name="name"
          className="inp"
          defaultValue={initialName}
          required
          maxLength={80}
        />
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Renaming…' : 'Rename block'}
      </button>
    </form>
  );
}
