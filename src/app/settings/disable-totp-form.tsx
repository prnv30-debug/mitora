'use client';

import { useActionState } from 'react';
import { disableTotpAction, type ActionState } from '@/lib/actions';

export function DisableTotpForm() {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(disableTotpAction, {});
  return (
    <form action={formAction} className="form" style={{ maxWidth: 460, marginTop: 16 }}>
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      <div className="field">
        <label className="label" htmlFor="totp-disable-password">Current password</label>
        <input
          className="inp"
          id="totp-disable-password"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          maxLength={72}
          required
        />
      </div>
      <div className="field">
        <label className="label" htmlFor="totp-disable-code">Authenticator or recovery code</label>
        <input
          className="inp"
          id="totp-disable-code"
          name="code"
          type="text"
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          placeholder="6-digit or recovery code"
          required
        />
        <span className="hint">Disabling deletes every remaining recovery code.</span>
      </div>
      <button type="submit" className="btn btn-danger" disabled={pending}>
        {pending ? 'Disabling…' : 'Disable two-factor'}
      </button>
    </form>
  );
}
