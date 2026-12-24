'use client';

import Link from 'next/link';
import { useActionState, useEffect, useRef } from 'react';
import { enableTotpAction, type ActionState } from '@/lib/actions';

export function EnableTotpForm({ setupState }: { setupState: 'pending' | 'enabled' | 'expired' }) {
  const [state, formAction, pending] = useActionState<ActionState, FormData>(enableTotpAction, {});
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.recoveryCodes) formRef.current?.reset();
  }, [state]);

  if (state.recoveryCodes?.length) {
    return (
      <div className="totp-recovery">
        <div className="banner-ok" role="status">{state.message}</div>
        <ul className="recovery-codes" aria-label="Recovery codes">
          {state.recoveryCodes.map((code) => (
            <li key={code}><code>{code}</code></li>
          ))}
        </ul>
        <p className="hint">
          Each code works once. Store them somewhere safe — they will not be shown again.
        </p>
        <Link href="/settings?twofa=enabled" className="btn btn-primary">Back to settings</Link>
      </div>
    );
  }

  if (setupState !== 'pending') {
    return (
      <div className="totp-recovery">
        {state.error && <div className="banner-error" role="alert">{state.error}</div>}
        <p className="hint">
          {setupState === 'enabled'
            ? 'Two-factor authentication is already enabled.'
            : 'No active authenticator setup was found. Start again from Settings.'}
        </p>
        <Link href="/settings" className="btn btn-primary">Back to settings</Link>
      </div>
    );
  }

  return (
    <form ref={formRef} action={formAction} className="form" style={{ maxWidth: 460, marginTop: 16 }}>
      {state.error && <div className="banner-error" role="alert">{state.error}</div>}
      <div className="field">
        <label className="label" htmlFor="totp-enable-code">6-digit code from your app</label>
        <input
          className="inp totp-code-input"
          id="totp-enable-code"
          name="code"
          type="text"
          inputMode="numeric"
          pattern="[0-9]{6}"
          autoComplete="one-time-code"
          spellCheck={false}
          maxLength={6}
          placeholder="000000"
          required
        />
      </div>
      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Verifying…' : 'Enable two-factor'}
      </button>
    </form>
  );
}
