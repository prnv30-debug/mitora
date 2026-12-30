import type { Metadata } from 'next';
import Link from 'next/link';
import { AppShell } from '@/components/shell';
import { revokeOtherSessionsAction, revokeSessionAction } from '@/lib/actions';
import { requireUser } from '@/lib/auth';
import { query, queryOne } from '@/lib/db';
import { describeUserAgent, formatSessionTime } from '@/lib/device';
import { isEmailConfigured } from '@/lib/email';
import { fmtDate } from '@/lib/format';
import { getCustomExercises } from '@/lib/queries';
import { UnitForm } from './unit-form';
import { CustomExerciseForm } from './custom-exercise-form';
import { RestAlertsForm } from './rest-alerts-form';
import { BeginTotpForm } from './begin-totp-form';
import { ChangePasswordForm } from './change-password-form';
import { InstallApp } from '@/components/install-app';
import { DeleteAccountForm } from './delete-form';
import { DisableTotpForm } from './disable-totp-form';
import { ResendVerificationForm } from './resend-verification-form';

export const metadata: Metadata = {
  title: 'Settings',
  robots: { index: false, follow: false },
};

type SessionRow = {
  id: string;
  user_agent: string | null;
  last_seen_at: Date | null;
  created_at: Date;
  active_now: boolean;
};

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ twofa?: string; session?: string }>;
}) {
  const user = await requireUser();
  const emailConfigured = isEmailConfigured();
  const { twofa, session } = await searchParams;
  const [info, security, sessions, customExercises] = await Promise.all([
    queryOne<{ created_at: string | Date; sessions: number; logs: number }>(
      `SELECT u.created_at,
         (SELECT count(*)::int FROM workout_sessions s WHERE s.athlete_id = u.id) AS sessions,
         (SELECT count(*)::int FROM set_logs l
            JOIN workout_sessions s ON s.id = l.session_id
           WHERE s.athlete_id = u.id) AS logs
       FROM users u WHERE u.id = $1`,
      [user.id],
    ),
    queryOne<{ active_sessions: number; recovery_codes_left: number; pending_totp: boolean }>(
      `SELECT
         (SELECT count(*)::int FROM sessions_auth s WHERE s.user_id = u.id AND s.expires_at > now()) AS active_sessions,
         (SELECT count(*)::int FROM recovery_codes r WHERE r.user_id = u.id AND r.used_at IS NULL) AS recovery_codes_left,
         (u.totp_pending_secret IS NOT NULL AND u.totp_pending_expires_at > now()) AS pending_totp
       FROM users u WHERE u.id = $1`,
      [user.id],
    ),
    query<SessionRow>(
      `SELECT id, user_agent, last_seen_at, created_at,
         (last_seen_at IS NOT NULL AND last_seen_at > now() - interval '5 minutes') AS active_now
       FROM sessions_auth
       WHERE user_id = $1 AND expires_at > now()
       ORDER BY (id = $2) DESC, COALESCE(last_seen_at, created_at) DESC
       LIMIT 20`,
      [user.id, user.sessionId],
    ),
    getCustomExercises(user.id),
  ]);
  const activeSessions = security?.active_sessions ?? sessions.length;
  const recoveryCodesLeft = security?.recovery_codes_left ?? 0;
  const statusMessage =
    twofa === 'enabled'
      ? 'Two-factor authentication enabled. Save your recovery codes.'
      : twofa === 'disabled'
        ? 'Two-factor authentication disabled. Recovery codes were deleted.'
        : session === 'revoked'
          ? 'Session revoked.'
          : session === 'others'
            ? 'Other sessions were signed out.'
            : null;

  return (
    <AppShell active="/settings">
      <div className="topline">
        <span>Settings · Account</span>
        <span>Signed in as {user.email}</span>
      </div>

      {statusMessage && (
        <div className="banner-ok" role="status" style={{ marginBottom: 20 }}>{statusMessage}</div>
      )}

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
            <div className="readout-sub">Shown on your account</div>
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

      <section className="sec" aria-labelledby="units-title">
        <div className="sec-head">
          <h2 id="units-title" className="sec-title">Weight unit</h2>
          <span className="sec-meta">Shown across the app</span>
        </div>
        <p className="page-sub" style={{ marginTop: 14 }}>
          Choose kilograms or pounds. All saved lifts stay exact; only the display and inputs change.
        </p>
        <UnitForm unit={user.weightUnit} />
      </section>

      <section className="sec" aria-labelledby="rest-alerts-title">
        <div className="sec-head">
          <h2 id="rest-alerts-title" className="sec-title">Rest alerts</h2>
          <span className="sec-meta">Sound · vibration · notification</span>
        </div>
        <p className="page-sub" style={{ marginTop: 14 }}>
          Get a sound, a vibration and a notification when your rest timer ends.
        </p>
        <RestAlertsForm />
      </section>

      <section className="sec" aria-labelledby="exercise-library-title">
        <div className="sec-head">
          <h2 id="exercise-library-title" className="sec-title">Exercise library</h2>
          <span className="sec-meta">{customExercises.length} custom {customExercises.length === 1 ? 'exercise' : 'exercises'}</span>
        </div>
        <p className="page-sub" style={{ marginTop: 14 }}>
          Add your own exercises. Custom exercises appear in the workout picker and the plan builder.
        </p>
        {customExercises.length > 0 && (
          <ul className="session-list">
            {customExercises.map((ex) => (
              <li className="session-row" key={ex.id}>
                <div className="session-info">
                  <div className="session-device">{ex.name}</div>
                  <div className="session-meta">{ex.primary.map((m) => m.replace(/_/g, ' ')).join(' / ')} · {ex.equipment}</div>
                </div>
              </li>
            ))}
          </ul>
        )}
        <CustomExerciseForm />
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

      <section className="sec" aria-labelledby="twofa-title">
        <div className="sec-head">
          <h2 id="twofa-title" className="sec-title">Two-factor authentication</h2>
          <span className="sec-meta">{user.totpEnabled ? 'Enabled · authenticator app' : 'Optional · TOTP app'}</span>
        </div>
        <p className="page-sub" style={{ marginTop: 14 }}>
          Add a 6-digit code from an authenticator app at sign-in. Recovery codes
          restore access if you lose the device.
        </p>
        {user.totpEnabled ? (
          <>
            <p className="hint" style={{ marginTop: 14 }}>
              {recoveryCodesLeft > 0
                ? `${recoveryCodesLeft} of 8 recovery ${recoveryCodesLeft === 1 ? 'code' : 'codes'} remaining.`
                : 'No recovery codes remaining. Disable and re-enable two-factor authentication to generate a new set.'}
            </p>
            <DisableTotpForm />
          </>
        ) : security?.pending_totp ? (
          <>
            <p className="hint" style={{ marginTop: 14 }}>Setup is in progress and expires within 10 minutes.</p>
            <div className="row" style={{ marginTop: 16, flexWrap: 'wrap' }}>
              <Link href="/settings/2fa" className="btn btn-primary">Finish setup</Link>
            </div>
          </>
        ) : (
          <BeginTotpForm />
        )}
      </section>

      <section className="sec" aria-labelledby="sessions-title">
        <div className="sec-head">
          <h2 id="sessions-title" className="sec-title">Active sessions</h2>
          <span className="sec-meta">
            {activeSessions} {activeSessions === 1 ? 'device' : 'devices'}
          </span>
        </div>
        <p className="page-sub" style={{ marginTop: 14 }}>
          Browsers signed in to your account. Revoking a session signs that browser
          out immediately; changing your password signs out every other device.
        </p>
        <ul className="session-list">
          {sessions.map((s) => {
            const current = s.id === user.sessionId;
            const activity = s.active_now
              ? 'Active now'
              : `Last active ${formatSessionTime(s.last_seen_at ?? s.created_at)}`;
            return (
              <li className="session-row" key={s.id} data-session-id={s.id}>
                <div className="session-info">
                  <div className="session-device">
                    {describeUserAgent(s.user_agent)}
                    {current && <span className="session-current">This device</span>}
                  </div>
                  <div className="session-meta">
                    {activity} · Signed in {formatSessionTime(s.created_at)}
                  </div>
                </div>
                <form action={revokeSessionAction}>
                  <input type="hidden" name="sessionId" value={s.id} />
                  <button type="submit" className={current ? 'btn btn-ghost btn-sm' : 'btn btn-danger btn-sm'}>
                    {current ? 'Sign out' : 'Revoke'}
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
        {activeSessions > sessions.length && (
          <p className="hint" style={{ marginTop: 12 }}>
            Showing the {sessions.length} most recent sessions of {activeSessions} active.
          </p>
        )}
        {activeSessions > 1 && (
          <form action={revokeOtherSessionsAction} style={{ marginTop: 16 }}>
            <button type="submit" className="btn">Sign out other devices</button>
          </form>
        )}
      </section>

      <section className="sec" aria-labelledby="app-title">
        <div className="sec-head">
          <h2 id="app-title" className="sec-title">Install app</h2>
          <span className="sec-meta">Home screen · Full screen</span>
        </div>
        <p className="page-sub" style={{ marginTop: 14 }}>
          Install Mitora on this device for a full-screen app experience with
          the same account and data. Updates go live automatically.
        </p>
        <InstallApp />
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
          Deleting your account removes your sign-in, plan activations,
          sessions, logs, and your personal workspace (with its blocks). This
          cannot be undone. Export first if you want a copy.
        </p>
        <DeleteAccountForm email={user.email} />
      </section>
    </AppShell>
  );
}
