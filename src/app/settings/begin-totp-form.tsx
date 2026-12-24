'use client';

import { useActionState } from 'react';
import { beginTotpSetupAction, type ActionState } from '@/lib/actions';

export function BeginTotpForm() {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(beginTotpSetupAction, {});
  return (
    <form action={formAction} className="form" style={{ maxWidth: 460, marginTop: 16 }}>
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      <div className="field">
        <label className="label" htmlFor="totp-setup-password">Current password</label>
        <input
          className="inp"
          id="totp-setup-password"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          maxLength={72}
          required
        />
        <span className="hint">Confirm it is you before generating a new authenticator key.</span>
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Starting…' : 'Set up authenticator'}
      </button>
    </form>
  );
}
