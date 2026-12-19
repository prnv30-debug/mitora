import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAuthUser } from '@/lib/auth';
import { WHATSAPP_URL } from '@/lib/contact';
import { isEmailConfigured } from '@/lib/email';
import { LoginForm } from './login-form';

export const metadata: Metadata = {
  title: 'Sign in',
  description: 'Sign in to your Mitora training ledger.',
  alternates: { canonical: '/login' },
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ reset?: string }>;
}) {
  const user = await getAuthUser();
  if (user) redirect('/today');
  const { reset } = await searchParams;
  const canResetPassword = isEmailConfigured();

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
            Mesocycles, RIR targets, and honest set counts — written down.
            Mitora plans the block, you log the work, and the numbers decide
            when the load moves.
          </p>
        </div>

        <div className="auth-meta">
          <span>01 — Plan</span>
          <span>02 — Log</span>
          <span>03 — Progress</span>
          <span>No streaks. No guessing.</span>
        </div>
      </section>

      <section className="auth-form-side">
        <div className="auth-form-wrap">
          <p className="auth-kicker">Session access</p>
          <h2 className="auth-title">Sign in</h2>
          <p className="auth-sub">Continue your current block.</p>
          {reset === '1' && (
            <div className="banner-ok" role="status" style={{ marginBottom: 16 }}>
              Password updated. Sign in with your new password.
            </div>
          )}
          <LoginForm />
          {canResetPassword && (
            <p className="hint" style={{ marginTop: 14 }}>
              <Link href="/forgot-password" className="link">Forgot password?</Link>
            </p>
          )}
          <p className="auth-alt">
            New here? <Link href="/register">Create an account →</Link>
          </p>
          <p className="hint" style={{ marginTop: 14 }}>
            New accounts open with a 5-week push / pull / legs block and three
            weeks of completed history already in the ledger.
          </p>
          <p className="auth-legal">
            By signing in you agree to the <Link href="/terms">Terms</Link> and{' '}
            <Link href="/privacy">Privacy Policy</Link>.
          </p>
          <p className="auth-dev">
            Developed by{' '}
            <a href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
              Pranav · WhatsApp ↗
            </a>
          </p>
        </div>
      </section>
    </div>
  );
}
