'use server';

import { redirect } from 'next/navigation';
import { after } from 'next/server';
import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { query, queryOne, queryRun, withTx, uid, todayDate } from './db';
import {
  clearTwoFactorChallenge,
  createTwoFactorChallenge,
  destroySession,
  getAuthUser,
  getTwoFactorChallenge,
  replaceSession,
  hashPassword,
  verifyPassword,
  DUMMY_PASSWORD_HASH,
  TWO_FACTOR_MAX_ATTEMPTS,
} from './auth';
import {
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  normalizeRecoveryCode,
  verifyTotpCode,
} from './totp';
import { ensureBuiltinExercises, createPersonalWorkspace } from './seed';
import { computeProgression, roundLoad } from './engine/progression';
import { clientIp, rateLimitDb } from './rate-limit';
import { normalizeUnit, toKg } from './format';
import { isEmailConfigured } from './email';
import {
  hashAuthToken,
  issueAuthToken,
  sendPasswordResetEmail,
  sendVerificationEmail,
} from './email-auth';

export type ActionState = {
  error?: string;
  ok?: boolean;
  message?: string;
  recoveryCodes?: string[];
};

const emailSchema = z
  .string()
  .max(254)
  .email()
  .transform((v) => v.normalize('NFKC').toLowerCase().trim());

const COMMON_PASSWORDS = new Set([
  'password123', 'password1234', 'password12345', '1234567890', '12345678910',
  'qwertyuiop', 'qwerty12345', 'iloveyou123', 'letmein1234', 'welcome1234',
  'admin12345', 'abc1234567', 'mitora1234', 'mitora12345', 'football123',
  '123456789', 'password1', 'qwerty123', 'iloveyou1', 'welcome1', 'admin123',
  'letmein123', 'football1', 'baseball1', 'dragon123', 'monkey123', 'trustno1',
  'sunshine1', 'princess1', 'superman1', 'mitora2026', 'mitora2025',
]);

// Common words that stay weak even when padded with digits or symbols.
const WEAK_PASSWORD_ROOT =
  /^(?:password|passw0rd|qwerty|qwertyuiop|asdfgh|zxcvbn|letmein|welcome|admin|iloveyou|football|baseball|dragon|monkey|abc123|123456|654321|111111|000000|mitora)(?:[0-9!@#$%^&*._-]*)$/;
const SEQUENTIAL_PASSWORD = /^(?:0123456789|1234567890|abcdefghij|qwertyuiop|asdfghjkl)/;

const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters.')
  .max(72, 'Password must be at most 72 characters.')
  .refine((v) => Buffer.byteLength(v, 'utf8') <= 72, 'Password is too long.')
  .refine((v) => {
    const lower = v.toLowerCase();
    if (COMMON_PASSWORDS.has(lower)) return false;
    if (WEAK_PASSWORD_ROOT.test(lower)) return false;
    if (SEQUENTIAL_PASSWORD.test(lower)) return false;
    if (/^(.)\1+$/.test(v)) return false;
    return true;
  }, 'That password is too common. Pick something unique.');

// Reject passwords built from the account's own name or email.
function passwordContextError(password: string, email: string, name: string): string | null {
  const lower = password.toLowerCase();
  const accountEmail = email.toLowerCase();
  const localPart = accountEmail.split('@')[0] ?? '';
  if (lower.includes(accountEmail)) return 'Password cannot contain your email address.';
  if (lower === accountEmail || (localPart.length >= 4 && lower === localPart)) {
    return 'Password cannot be the same as your email address.';
  }
  const cleanName = name.trim().toLowerCase();
  if (cleanName.length >= 4 && lower === cleanName) {
    return 'Password cannot be the same as your name.';
  }
  return null;
}

const loginPasswordSchema = z
  .string()
  .min(1)
  .max(72)
  .refine((v) => Buffer.byteLength(v, 'utf8') <= 72);

const authTokenSchema = z.string().min(20).max(200).regex(/^[A-Za-z0-9_-]+$/);

const INVALID_RESET_LINK = 'This password reset link is invalid or has expired. Request a new one.';
const INVALID_VERIFY_LINK =
  'This verification link is invalid or has expired. Request a new one from Settings.';

function cleanName(value: unknown, max: number): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function cleanNote(value: unknown, max: number): string {
  return String(value ?? '').replace(/\u0000/g, '').trim().slice(0, max);
}

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function isIntIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isFiniteIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

const PAIN_VALUES = new Set(['none', 'mild', 'sharp']);

export async function registerAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const ip = await clientIp();
  const rl = await rateLimitDb(`register:${ip}`, 6, 60 * 60);
  if (!rl.ok) {
    return { error: `Too many sign-up attempts. Try again in ${Math.ceil(rl.retryInSec / 60)} min.` };
  }
  const name = cleanName(formData.get('name'), 100);
  const emailRaw = String(formData.get('email') ?? '');
  const passwordRaw = String(formData.get('password') ?? '');
  if (name.length < 2) return { error: 'Name is too short.' };
  const emailParsed = emailSchema.safeParse(emailRaw);
  if (!emailParsed.success) return { error: 'Enter a valid email.' };
  const passParsed = passwordSchema.safeParse(passwordRaw);
  if (!passParsed.success) return { error: passParsed.error.issues[0]?.message ?? 'Invalid password.' };
  const email = emailParsed.data;
  const contextError = passwordContextError(passParsed.data, email, name);
  if (contextError) return { error: contextError };

  const passwordHash = await hashPassword(passParsed.data);
  const existing = await queryOne<{ id: string }>('SELECT id FROM users WHERE email = $1', [email]);
  if (existing) return { error: 'An account with this email already exists.' };

  await ensureBuiltinExercises();
  const userId = uid('usr');
  const verificationRequired = isEmailConfigured();
  try {
    await withTx(async (client) => {
      await client.query(
        'INSERT INTO users (id,name,email,password_hash,email_verification_required) VALUES ($1,$2,$3,$4,$5)',
        [userId, name, email, passwordHash, verificationRequired],
      );
      await createPersonalWorkspace(client, userId, name);
    });
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      return { error: 'An account with this email already exists.' };
    }
    throw err;
  }
  await replaceSession(userId);
  if (verificationRequired) {
    // Send after the response so sign-up is not slower for existing accounts.
    after(async () => {
      try {
        const token = await issueAuthToken(userId, 'verify');
        const sent = await sendVerificationEmail({ name, email }, token);
        if (!sent) console.error('[auth] verification email delivery failed');
      } catch {
        console.error('[auth] verification email setup failed');
      }
    });
  }
  redirect('/today');
}

export async function requestPasswordResetAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  if (!isEmailConfigured()) {
    return { error: 'Password reset is not available right now.' };
  }
  const emailParsed = emailSchema.safeParse(String(formData.get('email') ?? ''));
  if (!emailParsed.success) return { error: 'Enter a valid email address.' };
  const email = emailParsed.data;
  const ip = await clientIp();
  const [byIp, byEmail] = await Promise.all([
    rateLimitDb(`reset-request-ip:${ip}`, 5, 15 * 60),
    rateLimitDb(`reset-request-email:${email}`, 3, 15 * 60),
  ]);
  if (!byIp.ok || !byEmail.ok) {
    const wait = Math.max(byIp.ok ? 0 : byIp.retryInSec, byEmail.ok ? 0 : byEmail.retryInSec);
    return {
      error: `Too many password reset requests. Try again in ${Math.max(1, Math.ceil(wait / 60))} min.`,
    };
  }

  const row = await queryOne<{ id: string; name: string; email: string }>(
    'SELECT id, name, email FROM users WHERE email = $1',
    [email],
  );
  if (row) {
    const target = { id: row.id, name: row.name, email: row.email };
    // Queue delivery so the response time and message are the same for every email.
    after(async () => {
      try {
        const token = await issueAuthToken(target.id, 'reset');
        const sent = await sendPasswordResetEmail({ name: target.name, email: target.email }, token);
        if (!sent) console.error('[auth] password reset email delivery failed');
      } catch {
        console.error('[auth] password reset request failed');
      }
    });
  }
  return {
    ok: true,
    message: 'If an account exists for that email, a reset link is on its way. Check your inbox and spam folder.',
  };
}

export async function resetPasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tokenParsed = authTokenSchema.safeParse(String(formData.get('token') ?? ''));
  if (!tokenParsed.success) return { error: INVALID_RESET_LINK };
  const passParsed = passwordSchema.safeParse(String(formData.get('password') ?? ''));
  if (!passParsed.success) {
    return { error: passParsed.error.issues[0]?.message ?? 'Invalid password.' };
  }
  if (String(formData.get('confirm') ?? '') !== passParsed.data) {
    return { error: 'Passwords do not match.' };
  }

  const ip = await clientIp();
  const rl = await rateLimitDb(`reset-consume:${ip}`, 10, 15 * 60);
  if (!rl.ok) {
    return { error: `Too many attempts. Try again in ${Math.max(1, Math.ceil(rl.retryInSec / 60))} min.` };
  }
  const tokenHash = hashAuthToken(tokenParsed.data);
  const validToken = await queryOne<{ user_id: string; name: string; email: string }>(
    `SELECT t.user_id, u.name, u.email FROM auth_tokens t
     JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1 AND t.purpose = 'reset' AND t.expires_at > now()`,
    [tokenHash],
  );
  if (!validToken) return { error: INVALID_RESET_LINK };
  const contextError = passwordContextError(passParsed.data, validToken.email, validToken.name);
  if (contextError) return { error: contextError };
  const passwordHash = await hashPassword(passParsed.data);
  const consumed = await withTx(async (client) => {
    const token = await client.query<{ user_id: string }>(
      `SELECT user_id FROM auth_tokens
       WHERE token_hash = $1 AND purpose = 'reset' AND expires_at > now()
       FOR UPDATE`,
      [tokenHash],
    );
    const userId = token.rows[0]?.user_id;
    if (!userId) return false;
    const updated = await client.query(
      `UPDATE users
       SET password_hash = $1, email_verified_at = COALESCE(email_verified_at, now()),
           email_verification_required = false,
           totp_pending_secret = NULL, totp_pending_expires_at = NULL
       WHERE id = $2`,
      [passwordHash, userId],
    );
    if (updated.rowCount !== 1) return false;
    await client.query('DELETE FROM sessions_auth WHERE user_id = $1', [userId]);
    await client.query('DELETE FROM auth_tokens WHERE user_id = $1', [userId]);
    await client.query('DELETE FROM two_factor_challenges WHERE user_id = $1', [userId]);
    return true;
  });
  if (!consumed) return { error: INVALID_RESET_LINK };
  await destroySession();
  redirect('/login?reset=1');
}

export async function verifyEmailAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const tokenParsed = authTokenSchema.safeParse(String(formData.get('token') ?? ''));
  if (!tokenParsed.success) return { error: INVALID_VERIFY_LINK };

  const ip = await clientIp();
  const rl = await rateLimitDb(`verify-consume:${ip}`, 20, 15 * 60);
  if (!rl.ok) {
    return { error: `Too many attempts. Try again in ${Math.max(1, Math.ceil(rl.retryInSec / 60))} min.` };
  }
  const tokenHash = hashAuthToken(tokenParsed.data);
  const verified = await withTx(async (client) => {
    const token = await client.query<{ user_id: string }>(
      `SELECT user_id FROM auth_tokens
       WHERE token_hash = $1 AND purpose = 'verify' AND expires_at > now()
       FOR UPDATE`,
      [tokenHash],
    );
    const userId = token.rows[0]?.user_id;
    if (!userId) return false;
    const updated = await client.query(
      `UPDATE users
       SET email_verified_at = COALESCE(email_verified_at, now()),
           email_verification_required = false
       WHERE id = $1`,
      [userId],
    );
    if (updated.rowCount !== 1) return false;
    await client.query("DELETE FROM auth_tokens WHERE user_id = $1 AND purpose = 'verify'", [userId]);
    return true;
  });
  if (!verified) return { error: INVALID_VERIFY_LINK };
  revalidatePath('/', 'layout');
  redirect('/verify-email?done=1');
}

export async function resendVerificationAction(): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  if (!isEmailConfigured()) {
    return { error: 'Email verification is not available right now.' };
  }
  if (user.emailVerified) return { ok: true, message: 'Your email is already verified.' };

  const rl = await rateLimitDb(`verify-resend:${user.id}`, 3, 15 * 60);
  if (!rl.ok) {
    return {
      error: `Too many verification emails requested. Try again in ${Math.max(1, Math.ceil(rl.retryInSec / 60))} min.`,
    };
  }
  try {
    const token = await issueAuthToken(user.id, 'verify');
    const sent = await sendVerificationEmail({ name: user.name, email: user.email }, token);
    if (!sent) return { error: 'We could not send the verification email. Try again shortly.' };
  } catch {
    console.error('[auth] verification resend failed');
    return { error: 'We could not send the verification email. Try again shortly.' };
  }
  return { ok: true, message: 'Verification email sent. Check your inbox and spam folder.' };
}

export async function changePasswordAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`password-change:${user.id}`, 10, 60 * 60);
  if (!rl.ok) {
    return { error: `Too many password change attempts. Try again in ${Math.max(1, Math.ceil(rl.retryInSec / 60))} min.` };
  }

  const currentParsed = loginPasswordSchema.safeParse(String(formData.get('currentPassword') ?? ''));
  const passParsed = passwordSchema.safeParse(String(formData.get('password') ?? ''));
  if (!passParsed.success) {
    return { error: passParsed.error.issues[0]?.message ?? 'Invalid password.' };
  }
  if (String(formData.get('confirm') ?? '') !== passParsed.data) {
    return { error: 'New passwords do not match.' };
  }
  const contextError = passwordContextError(passParsed.data, user.email, user.name);
  if (contextError) return { error: contextError };
  if (!currentParsed.success) return { error: 'Current password is incorrect.' };

  const row = await queryOne<{ password_hash: string }>(
    'SELECT password_hash FROM users WHERE id = $1',
    [user.id],
  );
  const ok = row ? await verifyPassword(currentParsed.data, row.password_hash) : false;
  if (!ok || !row) return { error: 'Current password is incorrect.' };
  if (currentParsed.data === passParsed.data) {
    return { error: 'New password must be different from your current password.' };
  }

  const passwordHash = await hashPassword(passParsed.data);
  const changed = await withTx(async (client) => {
    const updated = await client.query(
      `UPDATE users
       SET password_hash = $1, totp_pending_secret = NULL, totp_pending_expires_at = NULL
       WHERE id = $2 AND password_hash = $3`,
      [passwordHash, user.id, row.password_hash],
    );
    if (updated.rowCount !== 1) return false;
    await client.query('DELETE FROM sessions_auth WHERE user_id = $1', [user.id]);
    await client.query('DELETE FROM auth_tokens WHERE user_id = $1', [user.id]);
    await client.query('DELETE FROM two_factor_challenges WHERE user_id = $1', [user.id]);
    return true;
  });
  if (!changed) return { error: 'Your password changed elsewhere. Try again.' };

  await replaceSession(user.id);
  return { ok: true, message: 'Password updated. Other sessions were signed out.' };
}

export async function loginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const emailParsed = emailSchema.safeParse(String(formData.get('email') ?? ''));
  const passParsed = loginPasswordSchema.safeParse(String(formData.get('password') ?? ''));
  if (!emailParsed.success || !passParsed.success) return { error: 'Invalid email or password.' };
  const email = emailParsed.data;
  const password = passParsed.data;
  const ip = await clientIp();

  const [byAccount, byIp, byPair] = await Promise.all([
    rateLimitDb(`login:${email}`, 20, 15 * 60),
    rateLimitDb(`login-ip:${ip}`, 60, 10 * 60),
    rateLimitDb(`login:${ip}:${email}`, 8, 10 * 60),
  ]);
  if (!byPair.ok || !byAccount.ok || !byIp.ok) {
    const wait = Math.max(byPair.ok ? 0 : byPair.retryInSec, byAccount.ok ? 0 : byAccount.retryInSec, byIp.ok ? 0 : byIp.retryInSec);
    return { error: `Too many attempts. Try again in ${Math.max(1, Math.ceil(wait / 60))} min.` };
  }

  const row = await queryOne<{ id: string; password_hash: string; totp_enabled: boolean }>(
    `SELECT id, password_hash, (totp_enabled_at IS NOT NULL) AS totp_enabled
     FROM users WHERE email = $1`,
    [email],
  );
  const okPassword = await verifyPassword(password, row?.password_hash ?? DUMMY_PASSWORD_HASH);
  if (!row || !okPassword) {
    return { error: 'Invalid email or password.' };
  }
  if (row.totp_enabled) {
    await createTwoFactorChallenge(row.id);
    redirect('/login/2fa');
  }
  await clearTwoFactorChallenge();
  await replaceSession(row.id);
  redirect('/today');
}

export async function logoutAction() {
  await destroySession();
  redirect('/login');
}

export async function beginTotpSetupAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  if (user.totpEnabled) return { error: 'Two-factor authentication is already enabled.' };
  const rl = await rateLimitDb(`twofa-setup:${user.id}`, 10, 60 * 60);
  if (!rl.ok) {
    return { error: `Too many two-factor setup attempts. Try again in ${Math.max(1, Math.ceil(rl.retryInSec / 60))} min.` };
  }
  const passwordParsed = loginPasswordSchema.safeParse(String(formData.get('currentPassword') ?? ''));
  if (!passwordParsed.success) return { error: 'Current password is incorrect.' };
  const row = await queryOne<{ password_hash: string }>(
    'SELECT password_hash FROM users WHERE id = $1',
    [user.id],
  );
  const ok = row ? await verifyPassword(passwordParsed.data, row.password_hash) : false;
  if (!ok) return { error: 'Current password is incorrect.' };

  const secret = generateTotpSecret();
  await queryRun(
    `UPDATE users
     SET totp_pending_secret = $1, totp_pending_expires_at = now() + interval '10 minutes'
     WHERE id = $2 AND totp_enabled_at IS NULL`,
    [secret, user.id],
  );
  redirect('/settings/2fa');
}

export async function enableTotpAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  if (user.totpEnabled) return { error: 'Two-factor authentication is already enabled.' };
  const rl = await rateLimitDb(`twofa-enable:${user.id}`, 10, 10 * 60);
  if (!rl.ok) {
    return { error: `Too many attempts. Try again in ${Math.max(1, Math.ceil(rl.retryInSec / 60))} min.` };
  }
  const code = String(formData.get('code') ?? '').trim();
  if (!/^\d{6}$/.test(code)) {
    return { error: 'Enter the 6-digit code from your authenticator app.' };
  }
  const row = await queryOne<{
    totp_pending_secret: string | null;
    totp_pending_expires_at: Date | null;
    totp_enabled_at: Date | null;
  }>(
    `SELECT totp_pending_secret, totp_pending_expires_at, totp_enabled_at
     FROM users WHERE id = $1`,
    [user.id],
  );
  if (row?.totp_enabled_at) return { error: 'Two-factor authentication is already enabled.' };
  if (
    !row?.totp_pending_secret ||
    !row.totp_pending_expires_at ||
    new Date(row.totp_pending_expires_at).getTime() <= Date.now()
  ) {
    return { error: 'Setup expired. Start two-factor setup again from Settings.' };
  }
  if (verifyTotpCode(row.totp_pending_secret, code) === null) {
    return { error: 'That code is not valid. Check your device time and try again.' };
  }

  const recoveryCodes = generateRecoveryCodes(8);
  const hashes = recoveryCodes.map(hashRecoveryCode);
  const enabled = await withTx(async (client) => {
    const updated = await client.query(
      `UPDATE users
       SET totp_secret = totp_pending_secret, totp_enabled_at = now(), totp_last_used_step = NULL,
           totp_pending_secret = NULL, totp_pending_expires_at = NULL
       WHERE id = $1 AND totp_enabled_at IS NULL AND totp_pending_secret = $2
         AND totp_pending_expires_at > now()`,
      [user.id, row.totp_pending_secret],
    );
    if (updated.rowCount !== 1) return false;
    await client.query('DELETE FROM recovery_codes WHERE user_id = $1', [user.id]);
    for (const hash of hashes) {
      await client.query(
        'INSERT INTO recovery_codes (id, user_id, code_hash) VALUES ($1, $2, $3)',
        [uid('rc'), user.id, hash],
      );
    }
    await client.query('DELETE FROM two_factor_challenges WHERE user_id = $1', [user.id]);
    return true;
  });
  if (!enabled) return { error: 'Setup could not be completed. Start again from Settings.' };

  revalidatePath('/settings');
  revalidatePath('/settings/2fa');
  return {
    ok: true,
    message: 'Two-factor authentication enabled. Save these recovery codes now — they will not be shown again.',
    recoveryCodes,
  };
}

export async function disableTotpAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  if (!user.totpEnabled) return { error: 'Two-factor authentication is not enabled.' };
  const rl = await rateLimitDb(`twofa-disable:${user.id}`, 10, 60 * 60);
  if (!rl.ok) {
    return { error: `Too many attempts. Try again in ${Math.max(1, Math.ceil(rl.retryInSec / 60))} min.` };
  }
  const passwordParsed = loginPasswordSchema.safeParse(String(formData.get('currentPassword') ?? ''));
  if (!passwordParsed.success) return { error: 'Current password is incorrect.' };
  const codeRaw = String(formData.get('code') ?? '').trim();
  if (!codeRaw || codeRaw.length > 24) {
    return { error: 'Enter a current authenticator or recovery code.' };
  }
  const isTotp = /^\d{6}$/.test(codeRaw);
  const recovery = isTotp ? null : normalizeRecoveryCode(codeRaw);
  if (!isTotp && !recovery) return { error: 'Enter a 6-digit code or a recovery code.' };

  const passwordRow = await queryOne<{ password_hash: string }>(
    'SELECT password_hash FROM users WHERE id = $1',
    [user.id],
  );
  const ok = passwordRow ? await verifyPassword(passwordParsed.data, passwordRow.password_hash) : false;
  if (!ok) return { error: 'Current password is incorrect.' };

  const disabled = await withTx(async (client) => {
    const locked = await client.query<{ totp_secret: string | null; totp_last_used_step: string | null }>(
      `SELECT totp_secret, totp_last_used_step FROM users
       WHERE id = $1 AND totp_enabled_at IS NOT NULL FOR UPDATE`,
      [user.id],
    );
    const row = locked.rows[0];
    if (!row?.totp_secret) return false;
    if (isTotp) {
      const afterStep = row.totp_last_used_step == null ? null : Number(row.totp_last_used_step);
      if (verifyTotpCode(row.totp_secret, codeRaw, { afterStep }) === null) return false;
    } else {
      const used = await client.query(
        `UPDATE recovery_codes SET used_at = now()
         WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL RETURNING id`,
        [user.id, hashRecoveryCode(recovery!)],
      );
      if (used.rowCount !== 1) return false;
    }
    const updated = await client.query(
      `UPDATE users
       SET totp_secret = NULL, totp_enabled_at = NULL, totp_last_used_step = NULL,
           totp_pending_secret = NULL, totp_pending_expires_at = NULL
       WHERE id = $1`,
      [user.id],
    );
    if (updated.rowCount !== 1) throw new Error('two-factor disable update failed');
    await client.query('DELETE FROM recovery_codes WHERE user_id = $1', [user.id]);
    await client.query('DELETE FROM two_factor_challenges WHERE user_id = $1', [user.id]);
    return true;
  });
  if (!disabled) return { error: 'Invalid authenticator or recovery code.' };

  await clearTwoFactorChallenge();
  revalidatePath('/settings');
  redirect('/settings?twofa=disabled');
}

type ChallengeVerifyResult =
  | { status: 'ok'; userId: string }
  | { status: 'expired' }
  | { status: 'exhausted' }
  | { status: 'invalid'; attemptsLeft: number };

export async function verifyTwoFactorLoginAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const challenge = await getTwoFactorChallenge();
  if (!challenge) {
    await clearTwoFactorChallenge();
    redirect('/login?twofa=expired');
  }
  const ip = await clientIp();
  const byAccount = await rateLimitDb(`twofa-verify:${challenge.userId}`, 20, 10 * 60);
  const byIp = await rateLimitDb(`twofa-verify-ip:${ip}`, 40, 10 * 60);
  if (!byAccount.ok || !byIp.ok) {
    const wait = Math.max(byAccount.ok ? 0 : byAccount.retryInSec, byIp.ok ? 0 : byIp.retryInSec);
    return { error: `Too many attempts. Try again in ${Math.max(1, Math.ceil(wait / 60))} min.` };
  }

  const raw = String(formData.get('code') ?? '').trim();
  let kind: 'totp' | 'recovery' | null = null;
  let normalizedRecovery = '';
  if (/^\d{6}$/.test(raw)) {
    kind = 'totp';
  } else if (raw.length <= 24) {
    const normalized = normalizeRecoveryCode(raw);
    if (normalized) {
      kind = 'recovery';
      normalizedRecovery = normalized;
    }
  }

  let result: ChallengeVerifyResult;
  try {
    result = await withTx<ChallengeVerifyResult>(async (client) => {
      const userResult = await client.query<{
        totp_secret: string | null;
        totp_last_used_step: string | null;
        totp_enabled: boolean;
      }>(
        `SELECT totp_secret, totp_last_used_step, (totp_enabled_at IS NOT NULL) AS totp_enabled
         FROM users WHERE id = $1 FOR UPDATE`,
        [challenge.userId],
      );
      const userRow = userResult.rows[0];
      const challengeResult = await client.query<{
        user_id: string;
        attempts: number;
        expires_at: Date;
      }>(
        'SELECT user_id, attempts, expires_at FROM two_factor_challenges WHERE id = $1 FOR UPDATE',
        [challenge.id],
      );
      const challengeRow = challengeResult.rows[0];
      if (
        !challengeRow ||
        challengeRow.user_id !== challenge.userId ||
        new Date(challengeRow.expires_at).getTime() <= Date.now() ||
        challengeRow.attempts >= TWO_FACTOR_MAX_ATTEMPTS
      ) {
        await client.query('DELETE FROM two_factor_challenges WHERE id = $1', [challenge.id]);
        return { status: 'expired' };
      }

      let valid = false;
      let usedStep: number | null = null;
      if (kind && userRow?.totp_enabled && userRow.totp_secret) {
        if (kind === 'totp') {
          const afterStep = userRow.totp_last_used_step == null ? null : Number(userRow.totp_last_used_step);
          usedStep = verifyTotpCode(userRow.totp_secret, raw, { afterStep });
          valid = usedStep !== null;
        } else {
          const used = await client.query(
            `UPDATE recovery_codes SET used_at = now()
             WHERE user_id = $1 AND code_hash = $2 AND used_at IS NULL RETURNING id`,
            [challenge.userId, hashRecoveryCode(normalizedRecovery)],
          );
          valid = used.rowCount === 1;
        }
      }

      if (!valid) {
        const bumped = await client.query<{ attempts: number }>(
          'UPDATE two_factor_challenges SET attempts = attempts + 1 WHERE id = $1 RETURNING attempts',
          [challenge.id],
        );
        const attempts = bumped.rows[0]?.attempts ?? TWO_FACTOR_MAX_ATTEMPTS;
        if (attempts >= TWO_FACTOR_MAX_ATTEMPTS) {
          await client.query('DELETE FROM two_factor_challenges WHERE id = $1', [challenge.id]);
          return { status: 'exhausted' };
        }
        return { status: 'invalid', attemptsLeft: TWO_FACTOR_MAX_ATTEMPTS - attempts };
      }

      if (kind === 'totp' && usedStep !== null) {
        const advanced = await client.query(
          `UPDATE users SET totp_last_used_step = $2
           WHERE id = $1 AND (totp_last_used_step IS NULL OR totp_last_used_step < $2)
           RETURNING id`,
          [challenge.userId, usedStep],
        );
        if (advanced.rowCount !== 1) throw new Error('two-factor step update failed');
      }
      const consumed = await client.query(
        'DELETE FROM two_factor_challenges WHERE id = $1 RETURNING id',
        [challenge.id],
      );
      if (consumed.rowCount !== 1) throw new Error('two-factor challenge consume failed');
      return { status: 'ok', userId: challenge.userId };
    });
  } catch (err) {
    console.error('[auth] two-factor verification failed', err);
    return { error: 'We could not verify that code. Try again.' };
  }

  if (result.status === 'invalid') {
    const base = kind ? 'Invalid verification code or recovery code.' : 'Enter a 6-digit code or a recovery code.';
    return { error: `${base} ${result.attemptsLeft} ${result.attemptsLeft === 1 ? 'attempt' : 'attempts'} left.` };
  }
  if (result.status === 'exhausted') {
    await clearTwoFactorChallenge();
    redirect('/login?twofa=exhausted');
  }
  if (result.status === 'expired') {
    await clearTwoFactorChallenge();
    redirect('/login?twofa=expired');
  }

  await clearTwoFactorChallenge();
  await replaceSession(result.userId);
  redirect('/today');
}

export async function revokeSessionAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sessionId = String(formData.get('sessionId') ?? '');
  if (!sessionId || sessionId.length > 100) redirect('/settings');
  if (sessionId === user.sessionId) {
    await destroySession();
    redirect('/login');
  }
  await queryRun('DELETE FROM sessions_auth WHERE id = $1 AND user_id = $2', [sessionId, user.id]);
  revalidatePath('/settings');
  redirect('/settings?session=revoked');
}

export async function revokeOtherSessionsAction(): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  await queryRun('DELETE FROM sessions_auth WHERE user_id = $1 AND id <> $2', [user.id, user.sessionId]);
  revalidatePath('/settings');
  redirect('/settings?session=others');
}

const rxSchema = z.object({
  exerciseId: z.string().min(1).max(100),
  sets: z.coerce.number().int().min(1).max(10),
  repMin: z.coerce.number().int().min(1).max(50),
  repMax: z.coerce.number().int().min(1).max(50),
  loadKg: z.coerce.number().min(0).max(1000),
  stepKg: z.coerce.number().min(0).max(100),
  restSec: z.coerce.number().int().min(30).max(600),
});

function rirCurve(weeks: number): number[] {
  // Deload is the final week and lives outside the array; targets fall 3 → 2 → 1.
  const trainingWeeks = Math.max(1, weeks - 1);
  return Array.from({ length: trainingWeeks }, (_, i) => {
    const pos = i / Math.max(trainingWeeks - 1, 1);
    if (pos < 0.34) return 3;
    if (pos < 0.67) return 2;
    return 1;
  });
}

type MesocycleFormInput = {
  name: string;
  weeks: number;
  dayNames: string[];
  parsedDays: Array<Array<z.infer<typeof rxSchema>>>;
  exerciseIds: Set<string>;
};

function parseMesocycleForm(formData: FormData): { error: string } | { data: MesocycleFormInput } {
  const name = cleanName(formData.get('name'), 120);
  const weeks = Math.max(3, Math.min(8, Math.trunc(Number(formData.get('weeks') ?? 5)) || 5));
  const dayNames = (formData.getAll('dayName') as string[])
    .map((s) => cleanName(s, 60))
    .filter(Boolean);
  if (!name) return { error: 'Mesocycle name is required.' };
  if (dayNames.length === 0) return { error: 'Add at least one training day.' };
  if (dayNames.length > 14) return { error: 'A block can have at most 14 training days.' };

  const payloads = formData.getAll('dayPayload') as string[];
  const weightUnit = normalizeUnit(formData.get('weightUnit'));
  const parsedDays: Array<Array<z.infer<typeof rxSchema>>> = [];
  const exerciseIds = new Set<string>();
  for (let di = 0; di < dayNames.length; di++) {
    let items: unknown[] = [];
    const payload = payloads[di] ?? '[]';
    if (payload.length > 50_000) return { error: `Day ${di + 1} payload is too large.` };
    try {
      const raw = JSON.parse(payload) as unknown;
      items = Array.isArray(raw) ? raw : [];
    } catch {
      items = [];
    }
    if (items.length > 20) return { error: `Day ${di + 1} has too many exercises.` };
    const rows: Array<z.infer<typeof rxSchema>> = [];
    for (const item of items) {
      const obj = item && typeof item === 'object' ? (item as Record<string, unknown>) : null;
      const candidate = obj && weightUnit === 'lb'
        ? {
            ...obj,
            loadKg: Math.round(toKg(Number(obj.loadKg), 'lb') * 100) / 100,
            stepKg: Math.round(toKg(Number(obj.stepKg), 'lb') * 100) / 100,
          }
        : item;
      const parsed = rxSchema.safeParse(candidate);
      if (parsed.success) rows.push(parsed.data);
    }
    if (rows.length === 0) return { error: `Add at least one exercise to day ${di + 1}.` };
    for (const row of rows) exerciseIds.add(row.exerciseId);
    parsedDays.push(rows);
  }
  return { data: { name, weeks, dayNames, parsedDays, exerciseIds } };
}

export async function createMesocycleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`meso-create:${user.id}`, 30, 60 * 60);
  if (!rl.ok) return { error: 'You are building blocks too quickly. Try again later.' };
  const workspaceId = String(formData.get('workspaceId') ?? '');
  const parsed = parseMesocycleForm(formData);
  if ('error' in parsed) return { error: parsed.error };
  const { name, weeks, dayNames, parsedDays, exerciseIds } = parsed.data;

  const membership = await queryOne<{ role: string }>(
    'SELECT role FROM memberships WHERE workspace_id = $1 AND user_id = $2',
    [workspaceId, user.id],
  );
  if (!membership) return { error: 'Workspace not found.' };
  if (membership.role !== 'coach') return { error: 'You can only build blocks in your own workspace.' };

  await ensureBuiltinExercises();
  const validExercises = await query<{ id: string }>(
    'SELECT id FROM exercises WHERE id = ANY($1::text[]) AND (is_builtin OR workspace_id = $2)',
    [[...exerciseIds], workspaceId],
  );
  if (validExercises.length !== exerciseIds.size) {
    return { error: 'One of those exercises is not available in this workspace.' };
  }

  const mesoId = uid('meso');
  await withTx(async (client) => {
    await client.query(
      'INSERT INTO mesocycles (id,workspace_id,name,weeks,goal,created_by) VALUES ($1,$2,$3,$4,$5,$6)',
      [mesoId, workspaceId, name, weeks, 'hypertrophy', user.id],
    );

    for (let di = 0; di < dayNames.length; di++) {
      const dayId = uid('day');
      await client.query('INSERT INTO days (id,mesocycle_id,name,order_index) VALUES ($1,$2,$3,$4)', [
        dayId, mesoId, dayNames[di], di,
      ]);
      const rows = parsedDays[di]!;
      for (let li = 0; li < rows.length; li++) {
        const v = rows[li]!;
        await client.query(
          `INSERT INTO prescriptions
             (id,day_id,exercise_id,order_index,sets,rep_min,rep_max,rir_by_week,load_kg,step_kg,rest_sec)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            uid('rx'), dayId, v.exerciseId, li, v.sets,
            Math.min(v.repMin, v.repMax), Math.max(v.repMin, v.repMax),
            JSON.stringify(rirCurve(weeks)), v.loadKg, v.stepKg, v.restSec,
          ],
        );
      }
    }
  });

  revalidatePath('/plan');
  redirect(`/plan/${mesoId}`);
}

export async function duplicateMesocycleAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sourceId = String(formData.get('blockId') ?? '');
  if (!sourceId || sourceId.length > 100) redirect('/plan');
  const rl = await rateLimitDb(`meso-create:${user.id}`, 30, 60 * 60);
  if (!rl.ok) redirect('/plan');

  const newId = await withTx(async (client) => {
    const mesoResult = await client.query<{
      id: string; workspace_id: string; name: string; weeks: number; goal: string;
    }>(
      `SELECT m.id, m.workspace_id, m.name, m.weeks, m.goal
       FROM mesocycles m
       JOIN memberships mem ON mem.workspace_id = m.workspace_id
       WHERE m.id = $1 AND mem.user_id = $2 AND mem.role = 'coach'
       FOR SHARE OF m`,
      [sourceId, user.id],
    );
    const source = mesoResult.rows[0];
    if (!source) return null;

    const [daysResult, rxResult] = await Promise.all([
      client.query<{ id: string; name: string; order_index: number }>(
        'SELECT id, name, order_index FROM days WHERE mesocycle_id = $1 ORDER BY order_index',
        [source.id],
      ),
      client.query<{
        day_id: string; exercise_id: string; order_index: number; sets: number;
        rep_min: number; rep_max: number; rir_by_week: number[];
        load_kg: number; step_kg: number; rest_sec: number; notes: string | null;
      }>(
        `SELECT p.day_id, p.exercise_id, p.order_index, p.sets, p.rep_min, p.rep_max,
                p.rir_by_week, p.load_kg, p.step_kg, p.rest_sec, p.notes
         FROM prescriptions p
         JOIN days d ON d.id = p.day_id
         WHERE d.mesocycle_id = $1
         ORDER BY d.order_index, p.order_index`,
        [source.id],
      ),
    ]);

    const importedId = uid('meso');
    const copySuffix = ' (copy)';
    const name = `${source.name.slice(0, 120 - copySuffix.length)}${copySuffix}`;
    await client.query(
      'INSERT INTO mesocycles (id,workspace_id,name,weeks,goal,created_by) VALUES ($1,$2,$3,$4,$5,$6)',
      [importedId, source.workspace_id, name, source.weeks, source.goal, user.id],
    );

    const dayMap = new Map<string, string>();
    for (const day of daysResult.rows) {
      const dayId = uid('day');
      dayMap.set(day.id, dayId);
      await client.query('INSERT INTO days (id,mesocycle_id,name,order_index) VALUES ($1,$2,$3,$4)', [
        dayId, importedId, day.name, day.order_index,
      ]);
    }
    for (const rx of rxResult.rows) {
      const dayId = dayMap.get(rx.day_id);
      if (!dayId) continue;
      await client.query(
        `INSERT INTO prescriptions
           (id,day_id,exercise_id,order_index,sets,rep_min,rep_max,rir_by_week,load_kg,step_kg,rest_sec,notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          uid('rx'), dayId, rx.exercise_id, rx.order_index, rx.sets, rx.rep_min, rx.rep_max,
          JSON.stringify(rx.rir_by_week), rx.load_kg, rx.step_kg, rx.rest_sec, rx.notes,
        ],
      );
    }
    return importedId;
  });

  if (!newId) redirect('/plan');
  revalidatePath('/plan');
  redirect(`/plan/${newId}`);
}

export async function updateMesocycleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const mesocycleId = String(formData.get('mesocycleId') ?? '');
  if (!mesocycleId || mesocycleId.length > 100) return { error: 'Mesocycle not found.' };
  const rl = await rateLimitDb(`meso-edit:${user.id}`, 60, 60 * 60);
  if (!rl.ok) return { error: 'You are editing blocks too quickly. Try again later.' };
  const parsed = parseMesocycleForm(formData);
  if ('error' in parsed) return { error: parsed.error };
  const { name, weeks, dayNames, parsedDays, exerciseIds } = parsed.data;

  await ensureBuiltinExercises();
  const outcome = await withTx(async (client): Promise<ActionState> => {
    const mesoResult = await client.query<{ workspace_id: string }>(
      `SELECT m.workspace_id
       FROM mesocycles m
       JOIN memberships mem ON mem.workspace_id = m.workspace_id
       WHERE m.id = $1 AND mem.user_id = $2 AND mem.role = 'coach'
       FOR UPDATE OF m`,
      [mesocycleId, user.id],
    );
    const meso = mesoResult.rows[0];
    if (!meso) return { error: 'Mesocycle not found or you cannot edit it.' };

    const usage = await client.query<{ used: boolean }>(
      `SELECT (
         EXISTS (SELECT 1 FROM assignments WHERE mesocycle_id = $1)
         OR EXISTS (
           SELECT 1 FROM workout_sessions
           WHERE mesocycle_id = $1
              OR day_id IN (SELECT id FROM days WHERE mesocycle_id = $1)
         )
       ) AS used`,
      [mesocycleId],
    );
    if (usage.rows[0]?.used) {
      return { error: 'This block has assignments or sessions. Duplicate it to change the program; rename is still available.' };
    }

    const validExercises = await client.query<{ id: string }>(
      'SELECT id FROM exercises WHERE id = ANY($1::text[]) AND (is_builtin OR workspace_id = $2)',
      [[...exerciseIds], meso.workspace_id],
    );
    if (validExercises.rows.length !== exerciseIds.size) {
      return { error: 'One of those exercises is not available in this workspace.' };
    }

    await client.query('UPDATE mesocycles SET name = $2, weeks = $3 WHERE id = $1', [
      mesocycleId, name, weeks,
    ]);
    await client.query('DELETE FROM days WHERE mesocycle_id = $1', [mesocycleId]);

    for (let di = 0; di < dayNames.length; di++) {
      const dayId = uid('day');
      await client.query('INSERT INTO days (id,mesocycle_id,name,order_index) VALUES ($1,$2,$3,$4)', [
        dayId, mesocycleId, dayNames[di], di,
      ]);
      const rows = parsedDays[di]!;
      for (let li = 0; li < rows.length; li++) {
        const v = rows[li]!;
        await client.query(
          `INSERT INTO prescriptions
             (id,day_id,exercise_id,order_index,sets,rep_min,rep_max,rir_by_week,load_kg,step_kg,rest_sec)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
          [
            uid('rx'), dayId, v.exerciseId, li, v.sets,
            Math.min(v.repMin, v.repMax), Math.max(v.repMin, v.repMax),
            JSON.stringify(rirCurve(weeks)), v.loadKg, v.stepKg, v.restSec,
          ],
        );
      }
    }
    return { ok: true };
  });

  if (outcome.error) return { error: outcome.error };
  revalidatePath('/plan');
  revalidatePath('/plan/[id]', 'page');
  revalidatePath(`/plan/${mesocycleId}`);
  revalidatePath(`/plan/${mesocycleId}/edit`);
  revalidatePath('/today');
  redirect(`/plan/${mesocycleId}`);
}

export async function renameMesocycleAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const blockId = String(formData.get('blockId') ?? '');
  if (!blockId || blockId.length > 100) return { error: 'Mesocycle not found.' };
  const name = cleanName(formData.get('name'), 120);
  if (!name) return { error: 'Mesocycle name is required.' };
  const rl = await rateLimitDb(`meso-edit:${user.id}`, 60, 60 * 60);
  if (!rl.ok) return { error: 'You are editing blocks too quickly. Try again later.' };

  const renamed = await queryOne<{ id: string }>(
    `UPDATE mesocycles m SET name = $3
     FROM memberships mem
     WHERE m.id = $1 AND mem.workspace_id = m.workspace_id
       AND mem.user_id = $2 AND mem.role = 'coach'
     RETURNING m.id`,
    [blockId, user.id, name],
  );
  if (!renamed) return { error: 'Mesocycle not found or you cannot rename it.' };

  revalidatePath('/plan');
  revalidatePath('/plan/[id]', 'page');
  revalidatePath(`/plan/${blockId}`);
  revalidatePath(`/plan/${blockId}/edit`);
  revalidatePath('/today');
  return { ok: true };
}

export async function activatePlanAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`plan-activate:${user.id}`, 120, 60 * 60);
  if (!rl.ok) return { error: 'Too many plan changes. Try again later.' };
  const mesocycleId = String(formData.get('mesocycleId') ?? '');
  const startDate = String(formData.get('startDate') ?? todayDate());
  if (!mesocycleId) return { error: 'Choose a block to activate.' };
  if (!isCalendarDate(startDate)) return { error: 'Start date is invalid.' };

  const meso = await queryOne<{ id: string; workspace_id: string }>(
    `SELECT m.id, m.workspace_id FROM mesocycles m
     JOIN memberships mem ON mem.workspace_id = m.workspace_id
     WHERE m.id = $1 AND mem.user_id = $2 AND mem.role = 'coach'`,
    [mesocycleId, user.id],
  );
  if (!meso) return { error: 'Mesocycle not found.' };

  const dayCount = await queryOne<{ n: number }>(
    'SELECT COUNT(*)::int AS n FROM days WHERE mesocycle_id = $1',
    [meso.id],
  );
  if (!dayCount || dayCount.n === 0) {
    return { error: 'Add at least one training day before activating this block.' };
  }

  await withTx(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `activate:${user.id}`,
    ]);
    await client.query(
      `UPDATE assignments SET active = false
       WHERE athlete_id = $1 AND active
         AND mesocycle_id IN (SELECT id FROM mesocycles WHERE workspace_id = $2)`,
      [user.id, meso.workspace_id],
    );
    await client.query(
      'INSERT INTO assignments (id,mesocycle_id,athlete_id,start_date,active) VALUES ($1,$2,$3,$4,true)',
      [uid('asgn'), meso.id, user.id, startDate],
    );
  });
  revalidatePath('/plan');
  revalidatePath('/plan/[id]', 'page');
  revalidatePath(`/plan/${mesocycleId}`);
  revalidatePath(`/plan/${mesocycleId}/edit`);
  revalidatePath('/today');
  return { ok: true };
}

export async function startWorkoutAction(): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`workout-start:${user.id}`, 60, 60 * 60);
  if (!rl.ok) redirect('/today');

  const sessionId = await withTx(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`live:${user.id}`]);
    const existing = await client.query<{ id: string }>(
      `SELECT id FROM workout_sessions
       WHERE athlete_id = $1 AND status = 'in_progress'
       ORDER BY started_at DESC NULLS LAST, id DESC LIMIT 1`,
      [user.id],
    );
    if (existing.rows[0]) return existing.rows[0].id;
    const id = uid('ses');
    await client.query(
      `INSERT INTO workout_sessions (id,athlete_id,date,status,started_at)
       VALUES ($1,$2,$3,'in_progress',now())`,
      [id, user.id, todayDate()],
    );
    return id;
  });
  revalidatePath('/today');
  redirect(`/workout/${sessionId}`);
}

export async function repeatWorkoutAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sourceId = String(formData.get('sessionId') ?? '');
  if (!sourceId || sourceId.length > 100) redirect('/today');
  const rl = await rateLimitDb(`workout-start:${user.id}`, 60, 60 * 60);
  if (!rl.ok) redirect('/today');

  const sessionId = await withTx(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`live:${user.id}`]);
    const source = await client.query<{ id: string }>(
      `SELECT id FROM workout_sessions
       WHERE id = $1 AND athlete_id = $2 AND status IN ('done','skipped')
       FOR SHARE`,
      [sourceId, user.id],
    );
    if (!source.rows[0]) return null;

    const existing = await client.query<{ id: string }>(
      `SELECT id FROM workout_sessions
       WHERE athlete_id = $1 AND status = 'in_progress'
       ORDER BY started_at DESC NULLS LAST, id DESC LIMIT 1`,
      [user.id],
    );
    if (existing.rows[0]) return existing.rows[0].id;

    const exerciseRows = await client.query<{ exercise_id: string }>(
      `SELECT exercise_id, MIN(ord) AS ord FROM (
         SELECT se.exercise_id, se.order_index AS ord
         FROM session_exercises se WHERE se.session_id = $1
         UNION ALL
         SELECT sl.exercise_id, 1000 + sl.set_index AS ord
         FROM set_logs sl WHERE sl.session_id = $1
         UNION ALL
         SELECT p.exercise_id, 2000 + p.order_index AS ord
         FROM workout_sessions s
         JOIN prescriptions p ON p.day_id = s.day_id
         WHERE s.id = $1
       ) source_exercises
       GROUP BY exercise_id
       ORDER BY MIN(ord), exercise_id`,
      [sourceId],
    );

    const id = uid('ses');
    await client.query(
      `INSERT INTO workout_sessions (id,athlete_id,date,status,started_at)
       VALUES ($1,$2,$3,'in_progress',now())`,
      [id, user.id, todayDate()],
    );
    for (let i = 0; i < exerciseRows.rows.length; i++) {
      await client.query(
        'INSERT INTO session_exercises (id,session_id,exercise_id,order_index) VALUES ($1,$2,$3,$4)',
        [uid('sex'), id, exerciseRows.rows[i]!.exercise_id, i],
      );
    }
    return id;
  });

  if (!sessionId) redirect('/today');
  revalidatePath('/today');
  revalidatePath('/progress');
  redirect(`/workout/${sessionId}`);
}

export async function addWorkoutExerciseAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sessionId = String(formData.get('sessionId') ?? '');
  const exerciseId = String(formData.get('exerciseId') ?? '');
  if (!sessionId || sessionId.length > 100 || !exerciseId || exerciseId.length > 100) return;
  const rl = await rateLimitDb(`workout-ex:${user.id}`, 300, 15 * 60);
  if (!rl.ok) return;

  await withTx(async (client) => {
    const session = await client.query<{ id: string }>(
      `SELECT id FROM workout_sessions
       WHERE id = $1 AND athlete_id = $2 AND status = 'in_progress' AND day_id IS NULL
       FOR UPDATE`,
      [sessionId, user.id],
    );
    if (!session.rows[0]) return;

    const exercise = await client.query<{ id: string }>(
      `SELECT e.id FROM exercises e
       WHERE e.id = $1
         AND (e.is_builtin OR e.workspace_id IN (SELECT workspace_id FROM memberships WHERE user_id = $2))`,
      [exerciseId, user.id],
    );
    if (!exercise.rows[0]) return;

    const order = await client.query<{ next: number }>(
      'SELECT COALESCE(MAX(order_index) + 1, 0)::int AS next FROM session_exercises WHERE session_id = $1',
      [sessionId],
    );
    await client.query(
      `INSERT INTO session_exercises (id,session_id,exercise_id,order_index)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (session_id, exercise_id) DO NOTHING`,
      [uid('sex'), sessionId, exerciseId, order.rows[0]?.next ?? 0],
    );
  });
  revalidatePath(`/workout/${sessionId}`);
}

export async function removeWorkoutExerciseAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sessionId = String(formData.get('sessionId') ?? '');
  const sessionExerciseId = String(formData.get('sessionExerciseId') ?? '');
  if (!sessionId || sessionId.length > 100 || !sessionExerciseId || sessionExerciseId.length > 100) return;
  const rl = await rateLimitDb(`workout-ex:${user.id}`, 300, 15 * 60);
  if (!rl.ok) return;

  await withTx(async (client) => {
    const session = await client.query<{ id: string }>(
      `SELECT id FROM workout_sessions
       WHERE id = $1 AND athlete_id = $2 AND status = 'in_progress' AND day_id IS NULL
       FOR UPDATE`,
      [sessionId, user.id],
    );
    if (!session.rows[0]) return;
    const row = await client.query<{ id: string }>(
      `SELECT se.id FROM session_exercises se
       WHERE se.id = $1 AND se.session_id = $2`,
      [sessionExerciseId, sessionId],
    );
    if (!row.rows[0]) return;
    await client.query(
      `DELETE FROM session_exercises se
       WHERE se.id = $1 AND NOT EXISTS (
         SELECT 1 FROM set_logs sl WHERE sl.session_exercise_id = se.id
       )`,
      [sessionExerciseId],
    );
  });
  revalidatePath(`/workout/${sessionId}`);
}

export async function discardWorkoutAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sessionId = String(formData.get('sessionId') ?? '');
  if (!sessionId || sessionId.length > 100) redirect('/today');
  const rl = await rateLimitDb(`workout-discard:${user.id}`, 60, 60 * 60);
  if (!rl.ok) redirect('/today');
  await withTx(async (client) => {
    const session = await client.query<{ id: string }>(
      `SELECT id FROM workout_sessions
       WHERE id = $1 AND athlete_id = $2 AND status = 'in_progress' AND day_id IS NULL
       FOR UPDATE`,
      [sessionId, user.id],
    );
    if (!session.rows[0]) return;
    await client.query('DELETE FROM workout_sessions WHERE id = $1', [sessionId]);
  });
  revalidatePath('/today');
  revalidatePath('/progress');
  redirect('/today');
}

export async function startSessionAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`session-start:${user.id}`, 60, 60 * 60);
  if (!rl.ok) redirect('/today');
  const assignmentId = String(formData.get('assignmentId') ?? '');
  const dayId = String(formData.get('dayId') ?? '');
  const week = Number(formData.get('week'));
  const date = String(formData.get('date') ?? todayDate());
  if (
    !assignmentId || assignmentId.length > 100 ||
    !dayId || dayId.length > 100 ||
    !isCalendarDate(date) || !Number.isInteger(week) || week < 1 || week > 52
  ) {
    redirect('/today');
  }

  const sessionId = await withTx(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [`live:${user.id}`]);
    const live = await client.query<{ id: string }>(
      `SELECT id FROM workout_sessions
       WHERE athlete_id = $1 AND status = 'in_progress'
       ORDER BY started_at DESC NULLS LAST, id DESC LIMIT 1`,
      [user.id],
    );
    if (live.rows[0]) return live.rows[0].id;

    const assignment = await client.query<{ id: string; mesocycle_id: string; weeks: number; start_date: string }>(
      `SELECT a.id, a.mesocycle_id, m.weeks, a.start_date
       FROM assignments a JOIN mesocycles m ON m.id = a.mesocycle_id
       WHERE a.id = $1 AND a.athlete_id = $2 AND a.active
       FOR SHARE OF a`,
      [assignmentId, user.id],
    );
    const asgn = assignment.rows[0];
    if (!asgn) return null;

    const startMs = new Date(`${String(asgn.start_date).slice(0, 10)}T00:00:00Z`).getTime();
    const dateMs = new Date(`${date}T00:00:00Z`).getTime();
    const todayMs = new Date(`${todayDate()}T00:00:00Z`).getTime();
    const computedWeek = Math.floor((dateMs - startMs) / (7 * 86400000)) + 1;
    if (
      !Number.isFinite(startMs) || !Number.isFinite(dateMs) ||
      dateMs < startMs || dateMs > todayMs ||
      computedWeek < 1 || computedWeek > Number(asgn.weeks) ||
      computedWeek !== week
    ) {
      return null;
    }

    const day = await client.query<{ id: string }>(
      'SELECT id FROM days WHERE id = $1 AND mesocycle_id = $2',
      [dayId, asgn.mesocycle_id],
    );
    if (!day.rows[0]) return null;

    const alreadyDone = await client.query<{ id: string }>(
      `SELECT id FROM workout_sessions
       WHERE assignment_id = $1 AND day_id = $2 AND week = $3 AND status = 'done'
       LIMIT 1`,
      [assignmentId, dayId, week],
    );
    if (alreadyDone.rows[0]) return null;

    const existing = await client.query<{ id: string }>(
      `SELECT id FROM workout_sessions
       WHERE assignment_id = $1 AND day_id = $2 AND week = $3 AND date = $4
         AND status IN ('planned','in_progress')
       LIMIT 1`,
      [assignmentId, dayId, week, date],
    );
    if (existing.rows[0]) {
      await client.query(
        `UPDATE workout_sessions
         SET status = 'in_progress', started_at = COALESCE(started_at, now())
         WHERE id = $1`,
        [existing.rows[0].id],
      );
      return existing.rows[0].id;
    }

    const id = uid('ses');
    await client.query(
      `INSERT INTO workout_sessions
         (id,assignment_id,athlete_id,mesocycle_id,week,day_id,date,status,started_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'in_progress',now())`,
      [id, assignmentId, user.id, asgn.mesocycle_id, week, dayId, date],
    );
    return id;
  });
  if (!sessionId) redirect('/today');
  revalidatePath('/today');
  redirect(`/workout/${sessionId}`);
}

export async function logSetAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sessionId = String(formData.get('sessionId') ?? '');
  const prescriptionId = String(formData.get('prescriptionId') ?? '');
  const exerciseId = String(formData.get('exerciseId') ?? '');
  const setIndex = Number(formData.get('setIndex'));
  const weightKg = Number(formData.get('weightKg'));
  const reps = Number(formData.get('reps'));
  const rir = Number(formData.get('rir'));
  const painRaw = String(formData.get('pain') ?? 'none');
  const pain = PAIN_VALUES.has(painRaw) ? painRaw : null;
  if (
    !isIntIn(setIndex, 0, 50) || !isFiniteIn(weightKg, 0, 1000) ||
    !isIntIn(reps, 1, 100) || !isIntIn(rir, 0, 5) || !pain
  ) return;

  const rl = await rateLimitDb(`log-set:${user.id}`, 400, 5 * 60);
  if (!rl.ok) return;
  if (!sessionId || sessionId.length > 100 || !prescriptionId || prescriptionId.length > 100 ||
      !exerciseId || exerciseId.length > 100) return;

  await withTx(async (client) => {
    const session = await client.query<{ id: string; status: string; day_id: string | null }>(
      'SELECT id, status, day_id FROM workout_sessions WHERE id = $1 AND athlete_id = $2 FOR UPDATE',
      [sessionId, user.id],
    );
    const current = session.rows[0];
    if (!current || current.status !== 'in_progress' || !current.day_id) return;

    const rx = await client.query<{ sets: number }>(
      'SELECT sets FROM prescriptions WHERE id = $1 AND day_id = $2 AND exercise_id = $3',
      [prescriptionId, current.day_id, exerciseId],
    );
    if (!rx.rows[0] || setIndex >= rx.rows[0].sets) return;

    await client.query(
      `INSERT INTO set_logs (id,session_id,prescription_id,exercise_id,set_index,weight_kg,reps,rir,completed,pain,logged_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,$9,now())
       ON CONFLICT (session_id, prescription_id, set_index)
       DO UPDATE SET weight_kg = EXCLUDED.weight_kg, reps = EXCLUDED.reps, rir = EXCLUDED.rir,
         pain = EXCLUDED.pain, completed = true, logged_at = now()`,
      [uid('log'), sessionId, prescriptionId, exerciseId, setIndex, weightKg, reps, rir, pain],
    );
  });
  revalidatePath(`/workout/${sessionId}`);
  revalidatePath('/today');
  revalidatePath('/progress');
}

export async function deleteSetLogAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const logId = String(formData.get('logId') ?? '');
  if (!logId || logId.length > 100) return;
  const rl = await rateLimitDb(`log-set:${user.id}`, 400, 5 * 60);
  if (!rl.ok) return;
  const sessionId = await withTx(async (client) => {
    const row = await client.query<{ session_id: string }>(
      `SELECT sl.session_id FROM set_logs sl
       JOIN workout_sessions s ON s.id = sl.session_id
       WHERE sl.id = $1 AND s.athlete_id = $2 AND s.status = 'in_progress'
       FOR UPDATE OF s`,
      [logId, user.id],
    );
    const found = row.rows[0];
    if (!found) return null;
    await client.query('DELETE FROM set_logs WHERE id = $1', [logId]);
    return found.session_id;
  });
  if (!sessionId) return;
  revalidatePath(`/workout/${sessionId}`);
  revalidatePath('/today');
  revalidatePath('/progress');
}

export async function finishSessionAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`session-finish:${user.id}`, 120, 60 * 60);
  if (!rl.ok) redirect('/today');
  const sessionId = String(formData.get('sessionId') ?? '');
  if (!sessionId || sessionId.length > 100) redirect('/today');
  const noteRaw = cleanNote(formData.get('note'), 2000);
  const note = noteRaw || null;

  const outcome = await withTx(async (client) => {
    const sessionResult = await client.query<{
      id: string; assignment_id: string | null; day_id: string | null;
      week: number | null; mesocycle_id: string | null;
    }>(
      `SELECT id, assignment_id, day_id, week, mesocycle_id
       FROM workout_sessions
       WHERE id = $1 AND athlete_id = $2 AND status = 'in_progress'
       FOR UPDATE`,
      [sessionId, user.id],
    );
    const session = sessionResult.rows[0];
    if (!session) return 'noop';

    if (!session.day_id) {
      const logged = await client.query<{ n: number }>(
        'SELECT COUNT(*)::int AS n FROM set_logs WHERE session_id = $1 AND completed',
        [sessionId],
      );
      if (!logged.rows[0] || logged.rows[0].n === 0) return 'empty';
    }

    if (session.day_id && session.week !== null) {
      const rxs = await client.query<{
        id: string; rep_min: number; rep_max: number; rir_by_week: number[];
        load_kg: number; step_kg: number;
      }>(
        `SELECT p.id, p.rep_min, p.rep_max, p.rir_by_week,
                COALESCE(pl.load_kg, p.load_kg) AS load_kg, p.step_kg
         FROM prescriptions p
         LEFT JOIN prescription_loads pl
           ON pl.prescription_id = p.id AND pl.assignment_id = $2
         WHERE p.day_id = $1
         ORDER BY p.order_index`,
        [session.day_id, session.assignment_id ?? ''],
      );

      for (const rx of rxs.rows) {
        const sets = await client.query<{ weight_kg: number; reps: number; rir: number; completed: boolean }>(
          `SELECT weight_kg, reps, rir, completed
           FROM set_logs
           WHERE session_id = $1 AND prescription_id = $2
           ORDER BY set_index`,
          [sessionId, rx.id],
        );
        if (sets.rows.length === 0) continue;

        const previous = await client.query<{ weight_kg: number; reps: number; rir: number; completed: boolean }>(
          `SELECT sl.weight_kg, sl.reps, sl.rir, sl.completed
           FROM set_logs sl
           JOIN workout_sessions s ON s.id = sl.session_id
           WHERE sl.prescription_id = $1 AND s.athlete_id = $2
             AND s.status = 'done' AND s.id <> $3
             AND s.id = (
               SELECT s2.id FROM workout_sessions s2
               JOIN set_logs sl2 ON sl2.session_id = s2.id
               WHERE sl2.prescription_id = $1 AND s2.athlete_id = $2
                 AND s2.status = 'done' AND s2.id <> $3
               ORDER BY s2.date DESC, s2.finished_at DESC NULLS LAST, s2.id DESC
               LIMIT 1
             )
           ORDER BY sl.set_index`,
          [rx.id, user.id, sessionId],
        );

        const decision = computeProgression({
          prescription: {
            repMin: rx.rep_min,
            repMax: rx.rep_max,
            rirByWeek: rx.rir_by_week,
            loadKg: rx.load_kg,
            stepKg: rx.step_kg,
          },
          week: session.week,
          sets: sets.rows.map((x) => ({
            weightKg: x.weight_kg, reps: x.reps, rir: x.rir, completed: x.completed,
          })),
          previousSets: previous.rows.map((x) => ({
            weightKg: x.weight_kg, reps: x.reps, rir: x.rir, completed: x.completed,
          })),
        });

        if (
          session.assignment_id &&
          (decision.action === 'increase' || decision.action === 'reduce')
        ) {
          const nextLoad = Math.max(0, Math.min(1000, roundLoad(decision.nextLoadKg)));
          await client.query(
            `INSERT INTO prescription_loads (assignment_id, prescription_id, load_kg, updated_at)
             VALUES ($1, $2, $3, now())
             ON CONFLICT (assignment_id, prescription_id)
             DO UPDATE SET load_kg = EXCLUDED.load_kg, updated_at = now()`,
            [session.assignment_id, rx.id, nextLoad],
          );
        }
      }
    }

    await client.query(
      "UPDATE workout_sessions SET status = 'done', finished_at = now(), note = $1 WHERE id = $2",
      [note, sessionId],
    );
    return 'done';
  });

  if (outcome === 'empty') redirect(`/workout/${sessionId}`);
  if (outcome !== 'done') return;
  revalidatePath('/today');
  revalidatePath('/progress');
  redirect('/today?done=1');
}

export async function skipSessionAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const sessionId = String(formData.get('sessionId') ?? '');
  if (!sessionId || sessionId.length > 100) return;
  const rl = await rateLimitDb(`session-skip:${user.id}`, 120, 60 * 60);
  if (!rl.ok) return;
  await queryRun(
    "UPDATE workout_sessions SET status = 'skipped', finished_at = now() WHERE id = $1 AND athlete_id = $2 AND status IN ('planned','in_progress')",
    [sessionId, user.id],
  );
  revalidatePath('/today');
}

export async function updateLoadAction(formData: FormData): Promise<void> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const prescriptionId = String(formData.get('prescriptionId') ?? '');
  const newLoad = Number(formData.get('newLoadKg'));
  if (!prescriptionId || prescriptionId.length > 100 || !isFiniteIn(newLoad, 0, 1000)) return;
  const rl = await rateLimitDb(`plan-load:${user.id}`, 120, 60 * 60);
  if (!rl.ok) return;
  const row = await queryOne<{ id: string; role: string }>(
    `SELECT p.id, mem.role
     FROM prescriptions p
     JOIN days d ON d.id = p.day_id
     JOIN mesocycles m ON m.id = d.mesocycle_id
     JOIN memberships mem ON mem.workspace_id = m.workspace_id
     WHERE p.id = $1 AND mem.user_id = $2`,
    [prescriptionId, user.id],
  );
  if (!row || row.role !== 'coach') return;
  await queryRun('UPDATE prescriptions SET load_kg = $1 WHERE id = $2', [roundLoad(newLoad), prescriptionId]);
  revalidatePath('/plan');
  revalidatePath('/today');
}

export async function setUnitAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`unit:${user.id}`, 60, 60);
  if (!rl.ok) return { error: 'Too many changes. Try again shortly.' };
  const unit = normalizeUnit(formData.get('weightUnit'));
  await queryRun('UPDATE users SET weight_unit = $1 WHERE id = $2', [unit, user.id]);
  revalidatePath('/', 'layout');
  return { ok: true, message: `Weights now show in ${unit}.` };
}

const MUSCLE_OPTIONS = [
  'chest', 'back', 'quads', 'hamstrings', 'glutes', 'calves',
  'front_delts', 'side_delts', 'rear_delts', 'biceps', 'triceps', 'forearms', 'abs',
] as const;
const EQUIPMENT_OPTIONS = ['barbell', 'dumbbell', 'machine', 'cable', 'bodyweight', 'other'] as const;

export async function createCustomExerciseAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`exercise-create:${user.id}`, 30, 60 * 60);
  if (!rl.ok) return { error: 'You are adding exercises too quickly. Try again later.' };
  const name = cleanName(formData.get('name'), 80);
  if (name.length < 2) return { error: 'Enter an exercise name.' };
  const muscle = String(formData.get('muscle') ?? '');
  const equipment = String(formData.get('equipment') ?? '');
  if (!MUSCLE_OPTIONS.includes(muscle as (typeof MUSCLE_OPTIONS)[number])) {
    return { error: 'Pick a primary muscle.' };
  }
  if (!EQUIPMENT_OPTIONS.includes(equipment as (typeof EQUIPMENT_OPTIONS)[number])) {
    return { error: 'Pick the equipment.' };
  }
  const ws = await queryOne<{ id: string }>(
    'SELECT id FROM workspaces WHERE owner_id = $1 ORDER BY created_at ASC LIMIT 1',
    [user.id],
  );
  if (!ws) return { error: 'Plan workspace not found.' };
  const dup = await queryOne<{ id: string }>(
    `SELECT id FROM exercises
     WHERE lower(name) = lower($1) AND (is_builtin OR workspace_id = $2)
     LIMIT 1`,
    [name, ws.id],
  );
  if (dup) return { error: 'That exercise already exists.' };
  await queryRun(
    `INSERT INTO exercises (id, workspace_id, name, primary_muscles, secondary_muscles, equipment, is_builtin)
     VALUES ($1, $2, $3, $4, $5, $6, false)`,
    [uid('ex'), ws.id, name, JSON.stringify([muscle]), JSON.stringify([]), equipment],
  );
  revalidatePath('/', 'layout');
  return { ok: true, message: `Added ${name}. It now shows in your exercise picker.` };
}

export async function saveExerciseNoteAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`note:${user.id}`, 120, 5 * 60);
  if (!rl.ok) return { error: 'Too many note changes. Try again shortly.' };
  const exerciseId = String(formData.get('exerciseId') ?? '');
  const note = String(formData.get('note') ?? '').replace(/\u0000/g, '').trim().slice(0, 500);
  const ex = await queryOne<{ id: string }>(
    `SELECT id FROM exercises
     WHERE id = $1 AND (is_builtin OR workspace_id IN (SELECT id FROM workspaces WHERE owner_id = $2))`,
    [exerciseId, user.id],
  );
  if (!ex) return { error: 'Exercise not found.' };
  if (!note) {
    await queryRun('DELETE FROM exercise_notes WHERE user_id = $1 AND exercise_id = $2', [user.id, exerciseId]);
    revalidatePath('/', 'layout');
    return { ok: true, message: 'Note cleared.' };
  }
  await queryRun(
    `INSERT INTO exercise_notes (user_id, exercise_id, note, updated_at)
     VALUES ($1, $2, $3, now())
     ON CONFLICT (user_id, exercise_id) DO UPDATE SET note = EXCLUDED.note, updated_at = now()`,
    [user.id, exerciseId, note],
  );
  revalidatePath('/', 'layout');
  return { ok: true, message: 'Note saved.' };
}

export async function logBodyWeightAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`bodyweight:${user.id}`, 30, 5 * 60);
  if (!rl.ok) return { error: 'Too many entries. Try again shortly.' };
  const raw = Number(formData.get('weight'));
  const unit = normalizeUnit(formData.get('weightUnit'));
  if (!Number.isFinite(raw) || raw <= 0) return { error: 'Enter a valid body weight.' };
  const kg = toKg(raw, unit);
  if (kg < 20 || kg > 500) return { error: 'Enter a weight between 20 and 500 kg (44 and 1102 lb).' };
  const dateRaw = String(formData.get('date') ?? '').trim();
  const date = dateRaw || todayDate();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || date > todayDate()) {
    return { error: 'Pick a valid date that is not in the future.' };
  }
  const rounded = Math.round(kg * 100) / 100;
  await queryRun(
    `INSERT INTO body_weights (id, user_id, date, weight_kg) VALUES ($1, $2, $3, $4)
     ON CONFLICT (user_id, date) DO UPDATE SET weight_kg = EXCLUDED.weight_kg`,
    [uid('bw'), user.id, date, rounded],
  );
  revalidatePath('/progress');
  revalidatePath('/today');
  return { ok: true, message: 'Body weight saved.' };
}

export async function deleteAccountAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  const rl = await rateLimitDb(`delete-account:${user.id}`, 5, 60 * 60);
  if (!rl.ok) return { error: 'Too many attempts. Try again later.' };
  const confirm = String(formData.get('confirm') ?? '').trim().toLowerCase();
  if (confirm !== user.email.toLowerCase()) {
    return { error: 'Type the email on your account exactly to confirm.' };
  }
  const password = String(formData.get('password') ?? '');
  const passParsed = loginPasswordSchema.safeParse(password);
  const hash = await queryOne<{ password_hash: string }>(
    'SELECT password_hash FROM users WHERE id = $1',
    [user.id],
  );
  const ok = passParsed.success && hash
    ? await verifyPassword(passParsed.data, hash.password_hash)
    : false;
  if (!ok) return { error: 'Password is incorrect.' };
  await withTx(async (client) => {
    await client.query('DELETE FROM workout_sessions WHERE athlete_id = $1', [user.id]);
    await client.query('DELETE FROM assignments WHERE athlete_id = $1', [user.id]);
    await client.query(
      `UPDATE mesocycles m SET created_by = w.owner_id
       FROM workspaces w
       WHERE w.id = m.workspace_id AND m.created_by = $1 AND w.owner_id <> $1`,
      [user.id],
    );
    await client.query('DELETE FROM workspaces WHERE owner_id = $1', [user.id]);
    await client.query('DELETE FROM memberships WHERE user_id = $1', [user.id]);
    await client.query('DELETE FROM sessions_auth WHERE user_id = $1', [user.id]);
    await client.query('DELETE FROM users WHERE id = $1', [user.id]);
  });
  await destroySession();
  redirect('/?deleted=1');
}
