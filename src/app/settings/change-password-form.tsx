'use client';

import { useActionState, useEffect, useRef } from 'react';
import { changePasswordAction, type ActionState } from '@/lib/actions';

export function ChangePasswordForm() {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(changePasswordAction, {});
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} action={formAction} className="form" style={{ maxWidth: 460, marginTop: 16 }}>
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      {state.ok && state.message && <div className="banner-ok" role="status">{state.message}</div>}
      <div className="field">
        <label className="label" htmlFor="current-password">Current password</label>
        <input
          className="inp"
          id="current-password"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          maxLength={72}
          required
        />
      </div>
      <div className="field">
        <label className="label" htmlFor="new-password">New password</label>
        <input
          className="inp"
          id="new-password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          maxLength={72}
          required
        />
        <span className="hint">At least 10 characters. Changing it signs out other devices.</span>
      </div>
      <div className="field">
        <label className="label" htmlFor="confirm-password">Confirm new password</label>
        <input
          className="inp"
          id="confirm-password"
          name="confirm"
          type="password"
          autoComplete="new-password"
          minLength={10}
          maxLength={72}
          required
        />
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Updating…' : 'Update password'}
      </button>
    </form>
  );
}
