'use client';

import { useActionState } from 'react';
import { resendVerificationAction, type ActionState } from '@/lib/actions';

export function ResendVerificationForm() {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    resendVerificationAction,
    {},
  );
  return (
    <form action={formAction} className="form" style={{ marginTop: 14, maxWidth: 460 }}>
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      {state.ok && state.message && (
        <div className="banner-ok" role="status">{state.message}</div>
      )}
      <div>
        <button type="submit" className="btn" disabled={pending}>
          {pending ? 'Sending…' : 'Resend verification email'}
        </button>
      </div>
    </form>
  );
}
