'use client';

import { useActionState } from 'react';
import { deleteAccountAction, type ActionState } from '@/lib/actions';

export function DeleteAccountForm({ email }: { email: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(deleteAccountAction, {});
  return (
    <form action={formAction} className="form" style={{ maxWidth: 460, marginTop: 16 }}>
      <label className="label" htmlFor="confirm">
        Type <span className="mono" style={{ color: 'var(--ink)' }}>{email}</span> to confirm
      </label>
      <input
        className="inp"
        id="confirm"
        name="confirm"
        type="email"
        autoComplete="off"
        placeholder={email}
        required
      />
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      <button type="submit" className="btn btn-danger" disabled={pending}>
        {pending ? 'Deleting…' : 'Delete my account'}
      </button>
      <p className="hint">
        This is immediate and permanent. Your workspaces, blocks, sessions,
        sets, and notes are removed. It cannot be undone.
      </p>
    </form>
  );
}
