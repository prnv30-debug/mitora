import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAuthUser, getTwoFactorChallenge } from '@/lib/auth';
import { TwoFactorForm } from './two-factor-form';

export const metadata: Metadata = {
  title: 'Two-factor verification',
  robots: { index: false, follow: false },
};

export default async function TwoFactorPage() {
  const user = await getAuthUser();
  if (user) redirect('/today');
  const challenge = await getTwoFactorChallenge();
  if (!challenge) redirect('/login');

  return (
    <div className="auth">
      <section className="auth-poster">
        <div className="auth-brand">
          <span className="brand-mark" aria-hidden="true">M</span>
          <span>
            <span className="brand-name">Mitora</span>
            <span className="brand-sub">Training Ledger · Est. 2026</span>
          </span>
        </div>

        <div>
          <p className="eyebrow" style={{ marginBottom: 20 }}>Volume · RIR · Double progression</p>
          <h1 className="auth-poster-title">
            The ledger <span className="accent">for lifters.</span>
          </h1>
          <p className="auth-poster-sub">
            One more check before the session opens. Your password was accepted —
            confirm it&apos;s really you with your second factor.
          </p>
        </div>

        <div className="auth-meta">
          <span>Password ✓</span>
          <span>Two-factor</span>
          <span>Ledger access</span>
          <span>No streaks. No guessing.</span>
        </div>
      </section>

      <section className="auth-form-side">
        <div className="auth-form-wrap">
          <p className="auth-kicker">Two-step verification</p>
          <h2 className="auth-title">Check your device</h2>
          <p className="auth-sub">
            Enter the 6-digit code from your authenticator app, or one unused recovery code.
          </p>
          <TwoFactorForm />
          <p className="hint" style={{ marginTop: 14 }}>
            This step expires in about 10 minutes. Lost your device? Use a recovery code.
          </p>
          <p className="auth-alt">
            <Link href="/login">Back to sign in</Link>
          </p>
          <p className="auth-legal">
            By signing in you agree to the <Link href="/terms">Terms</Link> and{' '}
            <Link href="/privacy">Privacy Policy</Link>.
          </p>
        </div>
      </section>
    </div>
  );
}
