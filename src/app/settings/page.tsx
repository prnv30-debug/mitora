import type { Metadata } from 'next';
import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import { queryOne } from '@/lib/db';
import { isEmailConfigured } from '@/lib/email';
import { fmtDate } from '@/lib/format';
import { ChangePasswordForm } from './change-password-form';
import { DeleteAccountForm } from './delete-form';
import { ResendVerificationForm } from './resend-verification-form';

export const metadata: Metadata = {
  title: 'Settings',
  robots: { index: false, follow: false },
};

export default async function SettingsPage() {
  const user = await requireUser();
  const emailConfigured = isEmailConfigured();
  const info = await queryOne<{ created_at: string | Date; sessions: number; logs: number }>(
    `SELECT u.created_at,
       (SELECT count(*)::int FROM workout_sessions s WHERE s.athlete_id = u.id) AS sessions,
       (SELECT count(*)::int FROM set_logs l
          JOIN workout_sessions s ON s.id = l.session_id
         WHERE s.athlete_id = u.id) AS logs
     FROM users u WHERE u.id = $1`,
    [user.id],
  );

  return (
    <AppShell active="/settings">
      <div className="topline">
        <span>Settings · Account</span>
        <span>Signed in as {user.email}</span>
      </div>

      <div className="page-head">
        <div>
          <p className="eyebrow">Account</p>
          <h1 className="page-title">The <span className="accent">fine print.</span></h1>
          <p className="page-sub">
            Your account and your ledger. Export the work whenever you want,
            and leave whenever you want — no email required.
          </p>
        </div>
      </div>

      <section className="sec" aria-labelledby="profile-title">
        <div className="sec-head">
          <h2 id="profile-title" className="sec-title">Profile</h2>
          <span className="sec-meta">Read-only for now</span>
        </div>
        <div className="readout">
          <div className="readout-cell">
            <div className="readout-k">Name</div>
            <div className="readout-v" style={{ fontSize: 22 }}>{user.name}</div>
            <div className="readout-sub">Displayed to workspace members</div>
          </div>
          <div className="readout-cell">
            <div className="readout-k">Email</div>
            <div className="readout-v" style={{ fontSize: 16 }}>{user.email}</div>
            <div className="readout-sub">
              {user.emailVerified
                ? 'Verified'
                : user.emailVerificationRequired
                  ? 'Not verified — check your inbox'
                  : 'Not verified'}
            </div>
          </div>
          <div className="readout-cell">
            <div className="readout-k">Member since</div>
            <div className="readout-v" style={{ fontSize: 22 }}>
              {info ? fmtDate(new Date(info.created_at).toISOString().slice(0, 10)) : '—'}
            </div>
            <div className="readout-sub">{info?.sessions ?? 0} sessions · {info?.logs ?? 0} sets</div>
          </div>
        </div>
        {!user.emailVerified && emailConfigured && (
          <>
            <p className="hint" style={{ marginTop: 16 }}>
              {user.emailVerificationRequired
                ? 'We sent a verification link to your inbox. Didn\'t get it?'
                : 'Send a one-time link to verify this email address.'}
            </p>
            <ResendVerificationForm />
          </>
        )}
      </section>

      <section className="sec" aria-labelledby="password-title">
        <div className="sec-head">
          <h2 id="password-title" className="sec-title">Password</h2>
          <span className="sec-meta">Sign out other sessions</span>
        </div>
        <p className="page-sub" style={{ marginTop: 14 }}>
          Change your password without waiting for email delivery. This browser
          stays signed in; every other session and outstanding reset links are revoked.
        </p>
        <ChangePasswordForm />
      </section>

      <section className="sec" aria-labelledby="data-title">
        <div className="sec-head">
          <h2 id="data-title" className="sec-title">Your data</h2>
          <span className="sec-meta">CSV · every logged set</span>
        </div>
        <p className="page-sub" style={{ marginTop: 14 }}>
          Download every set you have ever logged — date, week, day, exercise,
          load, reps, RIR, and session notes — in one spreadsheet-friendly file.
        </p>
        <div className="row" style={{ marginTop: 16, flexWrap: 'wrap' }}>
          <a href="/api/export" className="btn">Export sets (CSV)</a>
        </div>
      </section>

      <section className="sec danger-zone" aria-labelledby="danger-title">
        <div className="sec-head">
          <h2 id="danger-title" className="sec-title" style={{ color: 'var(--danger)' }}>Danger zone</h2>
          <span className="sec-meta">Immediate · permanent</span>
        </div>
        <p className="page-sub" style={{ marginTop: 14 }}>
          Deleting your account removes your sign-in, memberships, assignments,
          sessions, and any workspace you own (with its blocks and team data).
          Blocks you created in other people&apos;s workspaces stay with them.
          Export first if you want a copy.
        </p>
        <DeleteAccountForm email={user.email} />
      </section>
    </AppShell>
  );
}
