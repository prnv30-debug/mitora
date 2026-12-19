'use client';

import { useActionState } from 'react';
import { verifyEmailAction, type ActionState } from '@/lib/actions';

export function VerifyEmailForm({ token }: { token: string }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(
    verifyEmailAction,
    {},
  );
  return (
    <form action={formAction} className="form">
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      <input type="hidden" name="token" value={token} />
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={pending}>
        {pending ? 'Verifying email…' : 'Verify email'}
      </button>
      <p className="hint">
        This confirms you can receive mail at this address. The link can be
        used once.
      </p>
    </form>
  );
}
