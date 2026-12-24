'use client';

import { useActionState } from 'react';
import { verifyTwoFactorLoginAction, type ActionState } from '@/lib/actions';

export function TwoFactorForm() {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(verifyTwoFactorLoginAction, {});
  return (
    <form action={formAction} className="form">
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      <div className="field">
        <label className="label" htmlFor="twofa-code">Verification code</label>
        <input
          className="inp totp-code-input"
          id="twofa-code"
          name="code"
          type="text"
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          maxLength={20}
          placeholder="6-digit or recovery code"
          required
        />
      </div>
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={pending}>
        {pending ? 'Verifying…' : 'Verify and sign in'}
      </button>
    </form>
  );
}
