'use client';

import { useActionState } from 'react';
import { registerAction, type ActionState } from '@/lib/actions';

export function RegisterForm() {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(registerAction, {});
  return (
    <form action={formAction} className="form">
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      <div className="field">
        <label className="label" htmlFor="name">Name</label>
        <input className="inp" id="name" name="name" type="text" autoComplete="name" required maxLength={100} placeholder="Your name" />
      </div>
      <div className="field">
        <label className="label" htmlFor="email">Email</label>
        <input className="inp" id="email" name="email" type="email" autoComplete="email" spellCheck={false} autoCapitalize="none" required maxLength={254} placeholder="you@example.com" />
      </div>
      <div className="field">
        <label className="label" htmlFor="password">Password</label>
        <input className="inp" id="password" name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={72} placeholder="At least 10 characters, not a common one" />
        <span className="hint">At least 10 characters. Common passwords are rejected.</span>
      </div>
      <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={pending}>
        {pending ? 'Building ledger…' : 'Create account'}
        {!pending && (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        )}
      </button>
    </form>
  );
}
