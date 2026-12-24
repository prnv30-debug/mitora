'use client';

import { useActionState } from 'react';
import { loginAction, type ActionState } from '@/lib/actions';

export function LoginForm() {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(loginAction, {});
  return (
    <form action={formAction} className="form">
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      <div className="field">
        <label className="label" htmlFor="email">Email</label>
        <input className="inp" id="email" name="email" type="email" autoComplete="email" spellCheck={false} autoCapitalize="none" required maxLength={254} placeholder="you@example.com" />
      </div>
      <div className="field">
        <label className="label" htmlFor="password">Password</label>
        <input className="inp" id="password" name="password" type="password" autoComplete="current-password" required maxLength={200} placeholder="Your password" />
      </div>
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={pending}>
        {pending ? 'Checking…' : 'Sign in'}
        {!pending && (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        )}
      </button>
    </form>
  );
}
