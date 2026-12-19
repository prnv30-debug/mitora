'use client';

import { useActionState } from 'react';
import { resetPasswordAction, type ActionState } from '@/lib/actions';

export function ResetPasswordForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    resetPasswordAction,
    {},
  );
  return (
    <form action={formAction} className="form">
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      <input type="hidden" name="token" value={token} />
      <div className="field">
        <label className="label" htmlFor="new-password">New password</label>
        <input
          className="inp"
          id="new-password"
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={72}
          placeholder="At least 10 characters, not a common one"
        />
        <span className="hint">At least 10 characters. Common passwords are rejected.</span>
      </div>
      <div className="field">
        <label className="label" htmlFor="confirm-password">Confirm new password</label>
        <input
          className="inp"
          id="confirm-password"
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          maxLength={72}
          placeholder="Type it again"
        />
      </div>
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={pending}>
        {pending ? 'Updating password…' : 'Set new password'}
      </button>
      <p className="hint">
        Setting a new password signs you out everywhere. You can sign back in
        right after with the new one.
      </p>
    </form>
  );
}
