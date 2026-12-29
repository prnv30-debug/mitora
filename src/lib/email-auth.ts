import { createHash, randomBytes } from 'node:crypto';
import { queryOne, uid, withTx } from './db';
import { emailSiteUrl, escapeHtml, sendEmail } from './email';

export type AuthTokenPurpose = 'reset' | 'verify';

const TOKEN_TTL_SECONDS: Record<AuthTokenPurpose, number> = {
  reset: 30 * 60,
  verify: 24 * 60 * 60,
};

export function hashAuthToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

// Read-only check used when opening an email link, before showing the form.
export async function isValidAuthToken(token: string, purpose: AuthTokenPurpose): Promise<boolean> {
  const row = await queryOne<{ ok: number }>(
    `SELECT 1 AS ok FROM auth_tokens
     WHERE token_hash = $1 AND purpose = $2 AND expires_at > now()`,
    [hashAuthToken(token), purpose],
  );
  return row !== null;
}

export async function issueAuthToken(userId: string, purpose: AuthTokenPurpose): Promise<string> {
  const token = randomBytes(32).toString('base64url');
  const tokenHash = hashAuthToken(token);
  await withTx(async (client) => {
    await client.query('DELETE FROM auth_tokens WHERE user_id = $1 AND purpose = $2', [userId, purpose]);
    await client.query("DELETE FROM auth_tokens WHERE expires_at < now() - interval '1 day'");
    await client.query(
      `INSERT INTO auth_tokens (id, user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))`,
      [uid('tok'), userId, purpose, tokenHash, TOKEN_TTL_SECONDS[purpose]],
    );
  });
  return token;
}

type EmailRecipient = { name: string; email: string };

function displayName(name: string): string {
  return name.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100) || 'there';
}

function emailHtml({
  name,
  intro,
  ctaLabel,
  url,
  expiry,
  ignore,
}: {
  name: string;
  intro: string;
  ctaLabel: string;
  url: string;
  expiry: string;
  ignore: string;
}): string {
  const safeName = escapeHtml(displayName(name));
  const safeUrl = escapeHtml(url);
  return `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Mitora</title></head>
<body style="margin:0;padding:0;background:#0b0c0a;">
  <div style="background:#0b0c0a;padding:32px 16px;">
    <div style="max-width:520px;margin:0 auto;background:#f4f4ef;color:#11130f;padding:28px;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;">
      <p style="margin:0 0 18px;font-size:11px;letter-spacing:0.16em;text-transform:uppercase;color:#5a5f54;">Mitora · Training Ledger</p>
      <p style="margin:0 0 14px;">Hi ${safeName},</p>
      <p style="margin:0 0 22px;">${intro}</p>
      <p style="margin:0 0 22px;">
        <a href="${safeUrl}" style="display:inline-block;background:#11130f;color:#f4f4ef;text-decoration:none;padding:12px 18px;font-weight:bold;">${ctaLabel}</a>
      </p>
      <p style="margin:0 0 18px;color:#5a5f54;font-size:13px;">This link ${expiry}. ${ignore}</p>
      <p style="margin:0 0 6px;color:#5a5f54;font-size:12px;">Or paste this link into your browser:</p>
      <p style="margin:0;font-size:12px;word-break:break-all;"><a href="${safeUrl}" style="color:#11130f;">${safeUrl}</a></p>
    </div>
  </div>
</body>
</html>`;
}

export async function sendPasswordResetEmail(user: EmailRecipient, token: string): Promise<boolean> {
  const url = `${emailSiteUrl()}/reset-password?token=${encodeURIComponent(token)}`;
  const name = displayName(user.name);
  const subject = 'Reset your Mitora password';
  const intro = 'We received a request to reset your Mitora password. Choose a new one using the link below.';
  const text = [
    `Hi ${name},`,
    '',
    intro,
    '',
    url,
    '',
    'This link expires in 30 minutes and can be used once. If you did not request a password reset, ignore this email — your password will not change.',
    '',
    '— Mitora · Training Ledger',
  ].join('\n');
  const html = emailHtml({
    name,
    intro,
    ctaLabel: 'Reset password',
    url,
    expiry: 'expires in 30 minutes and can be used once',
    ignore: 'If you did not request a password reset, ignore this email — your password will not change.',
  });
  return sendEmail({ to: user.email, subject, text, html });
}

export async function sendVerificationEmail(user: EmailRecipient, token: string): Promise<boolean> {
  const url = `${emailSiteUrl()}/verify-email?token=${encodeURIComponent(token)}`;
  const name = displayName(user.name);
  const subject = 'Verify your Mitora email';
  const intro = 'Confirm this email address for your Mitora account.';
  const text = [
    `Hi ${name},`,
    '',
    intro,
    '',
    url,
    '',
    'This link expires in 24 hours and can be used once. If you did not create a Mitora account, ignore this email.',
    '',
    '— Mitora · Training Ledger',
  ].join('\n');
  const html = emailHtml({
    name,
    intro,
    ctaLabel: 'Verify email',
    url,
    expiry: 'expires in 24 hours and can be used once',
    ignore: 'If you did not create a Mitora account, ignore this email.',
  });
  return sendEmail({ to: user.email, subject, text, html });
}
