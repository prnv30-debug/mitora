import type { Metadata } from 'next';
import Link from 'next/link';
import QRCode from 'qrcode';
import { AppShell } from '@/components/shell';
import { requireUser } from '@/lib/auth';
import { queryOne } from '@/lib/db';
import { buildOtpauthUri, formatTotpSecret } from '@/lib/totp';
import { EnableTotpForm } from './enable-form';

export const metadata: Metadata = {
  title: 'Set up two-factor authentication',
  robots: { index: false, follow: false },
};

export default async function TotpSetupPage() {
  const user = await requireUser();
  const row = await queryOne<{
    totp_enabled_at: Date | null;
    totp_pending_secret: string | null;
    pending: boolean;
  }>(
    `SELECT totp_enabled_at, totp_pending_secret,
       (totp_pending_secret IS NOT NULL AND totp_pending_expires_at > now()) AS pending
     FROM users WHERE id = $1`,
    [user.id],
  );
  const enabled = !!row?.totp_enabled_at;
  const pendingSecret = !enabled && row?.pending ? row.totp_pending_secret : null;
  const setupState: 'pending' | 'enabled' | 'expired' = enabled
    ? 'enabled'
    : pendingSecret
      ? 'pending'
      : 'expired';

  let qrSvg: string | null = null;
  let formattedSecret: string | null = null;
  if (pendingSecret) {
    const uri = buildOtpauthUri({ secret: pendingSecret, accountName: user.email, issuer: 'Mitora' });
    qrSvg = await QRCode.toString(uri, {
      type: 'svg',
      margin: 1,
      width: 240,
      errorCorrectionLevel: 'M',
      color: { dark: '#000000', light: '#ffffff' },
    });
    formattedSecret = formatTotpSecret(pendingSecret);
  }

  return (
    <AppShell active="/settings">
      <div className="topline">
        <span>Settings · Two-factor authentication</span>
        <span>Signed in as {user.email}</span>
      </div>

      <div className="page-head">
        <div>
          <p className="eyebrow">Account security</p>
          <h1 className="page-title">
            {enabled ? (
              <>Two-factor is <span className="accent">on.</span></>
            ) : pendingSecret ? (
              <>Scan. Verify. <span className="accent">Locked.</span></>
            ) : (
              <>Setup <span className="accent">expired.</span></>
            )}
          </h1>
          <p className="page-sub">
            {enabled
              ? 'This account asks for a code from your authenticator app when signing in.'
              : pendingSecret
                ? 'Add Mitora to an authenticator app, then confirm the first 6-digit code. Setup expires 10 minutes after you start.'
                : 'No active authenticator setup was found. Start again from Settings.'}
          </p>
        </div>
      </div>

      <section className="sec" aria-labelledby="totp-flow-title">
        <div className="sec-head">
          <h2 id="totp-flow-title" className="sec-title">
            {enabled ? 'Authenticator active' : pendingSecret ? 'Add to your authenticator' : 'Setup expired'}
          </h2>
          <span className="sec-meta">
            {enabled ? 'TOTP enabled' : pendingSecret ? 'TOTP · SHA-1 · 6 digits · 30s' : 'Nothing saved'}
          </span>
        </div>
        <div>
          {pendingSecret && qrSvg && formattedSecret ? (
            <>
              <p className="page-sub" style={{ marginTop: 14 }}>
                1 · Scan this QR code or enter the key manually in your authenticator app.
              </p>
              <div className="totp-setup-grid">
                <div
                  className="qr-frame"
                  role="img"
                  aria-label={`QR code to add Mitora for ${user.email} to an authenticator app`}
                  dangerouslySetInnerHTML={{ __html: qrSvg }}
                />
                <div>
                  <p className="hint">Can&apos;t scan? Enter this key manually:</p>
                  <code className="totp-secret">{formattedSecret}</code>
                  <p className="hint">Account: {user.email}</p>
                  <p className="hint">Keep this key private. Anyone with it can generate your codes.</p>
                </div>
              </div>
            </>
          ) : null}
        </div>
        <p className="page-sub" style={{ marginTop: 14 }}>
          {enabled
            ? 'Manage recovery codes or turn off two-factor authentication from Settings.'
            : pendingSecret
              ? '2 · Enter the code currently shown in your app. You will receive 8 single-use recovery codes before setup finishes.'
              : 'Start two-factor setup again from Settings; the previous key can no longer be used.'}
        </p>
        <EnableTotpForm setupState={setupState} />
        {pendingSecret && (
          <p className="hint" style={{ marginTop: 16 }}>
            <Link href="/settings" className="link">Cancel setup</Link>
          </p>
        )}
      </section>
    </AppShell>
  );
}
