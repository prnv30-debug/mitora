'use client';

import { useActionState } from 'react';
import { requestPasswordResetAction, type ActionState } from '@/lib/actions';

export function ForgotPasswordForm() {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    requestPasswordResetAction,
    {},
  );
  return (
    <form action={formAction} className="form">
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      {state.ok && state.message && (
        <div className="banner-ok" role="status">{state.message}</div>
      )}
      <div className="field">
        <label className="label" htmlFor="email">Email</label>
        <input
          className="inp"
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          spellCheck={false}
          autoCapitalize="none"
          required
          maxLength={254}
          placeholder="you@example.com"
        />
        <span className="hint">Use the email on your Mitora account.</span>
      </div>
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={pending}>
        {pending ? 'Sending…' : 'Send reset link'}
      </button>
    </form>
  );
}
