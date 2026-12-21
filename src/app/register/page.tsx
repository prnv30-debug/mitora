import type { Metadata } from 'next';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getAuthUser } from '@/lib/auth';
import { WHATSAPP_URL } from '@/lib/contact';
import { RegisterForm } from './register-form';

export const metadata: Metadata = {
  title: 'Create account',
  description:
    'Start a Mitora training ledger: log workouts from the full exercise library and track your progress.',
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
            No streaks to game, no readiness score. Pick exercises from the full
            library, log sets with RIR, and watch every lift trend. Build a
            written plan when you want structure.
          </p>
        </div>

        <div className="auth-meta">
          <span>Full exercise library</span>
          <span>Sets logged with RIR</span>
          <span>e1RM trends</span>
          <span>Plans optional</span>
        </div>
      </section>

      <section className="auth-form-side">
        <div className="auth-form-wrap">
          <p className="auth-kicker">New athlete file</p>
          <h2 className="auth-title">Create account</h2>
          <p className="auth-sub">Start with a clean ledger. Log any workout, any time.</p>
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
