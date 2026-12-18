import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAuthUser } from '@/lib/auth';
import { WHATSAPP_URL } from '@/lib/contact';
import { RegisterForm } from './register-form';

export const metadata: Metadata = {
  title: 'Create account',
  description:
    'Start a Mitora training ledger with a seeded five-week push / pull / legs block and three weeks of history.',
  alternates: { canonical: '/register' },
};

export default async function RegisterPage() {
  const user = await getAuthUser();
  if (user) redirect('/today');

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
          <p className="eyebrow" style={{ marginBottom: 20 }}>Written down beats remembered</p>
          <h1 className="auth-poster-title">
            Write it down. <span className="accent">Then lift it.</span>
          </h1>
          <p className="auth-poster-sub">
            No streaks to game, no readiness score. A block is planned, sets are
            logged with RIR, and loads move only when the rules say they move.
          </p>
        </div>

        <div className="auth-meta">
          <span>RIR 3 → 2 → 1</span>
          <span>Top range → +load</span>
          <span>2 misses → −5%</span>
          <span>Final week — deload</span>
        </div>
      </section>

      <section className="auth-form-side">
        <div className="auth-form-wrap">
          <p className="auth-kicker">New athlete file</p>
          <h2 className="auth-title">Create account</h2>
          <p className="auth-sub">Start with a 5-week block and three weeks of history.</p>
          <RegisterForm />
          <p className="auth-alt">
            Already training? <Link href="/login">Sign in →</Link>
          </p>
          <p className="auth-legal">
            By creating an account you agree to the <Link href="/terms">Terms</Link>{' '}
            and <Link href="/privacy">Privacy Policy</Link>.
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
