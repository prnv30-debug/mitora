import { createHash, randomBytes } from 'node:crypto';
import { cache } from 'react';
import { normalizeUnit, type WeightUnit } from './format';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import bcrypt from 'bcryptjs';
import { queryOne, queryRun, uid } from './db';
import { sanitizeUserAgent } from './device';

const COOKIE = 'mitora_session';
const TWO_FACTOR_COOKIE = 'mitora_2fa';
const SESSION_DAYS = 30;
const CHALLENGE_MINUTES = 10;
export const TWO_FACTOR_MAX_ATTEMPTS = 5;

function sessionTokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function sessionCookieOptions(expires?: Date) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    priority: 'high' as const,
    ...(expires ? { expires } : { maxAge: 0 }),
  };
}

// Compared against when an email is unknown so response timing does not reveal
// whether an account exists.
export const DUMMY_PASSWORD_HASH =
  '$2b$12$Zu0e4faVaOT3QIpTNt6aUexjFFcqQYFNNcr77LBJgxI5bD.mqhjui';

export type AuthUser = {
  id: string;
  sessionId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  emailVerificationRequired: boolean;
  totpEnabled: boolean;
  weightUnit: WeightUnit;
};

export type TwoFactorChallenge = {
  id: string;
  userId: string;
  attempts: number;
  expiresAt: Date;
};

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function createSession(userId: string): Promise<void> {
  await queryRun('DELETE FROM sessions_auth WHERE expires_at < now()');
  const token = randomBytes(32).toString('base64url');
  const id = uid('sess');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
  const reqHeaders = await headers();
  const userAgent = sanitizeUserAgent(reqHeaders.get('user-agent'));
  await queryRun(
    `INSERT INTO sessions_auth (id,user_id,expires_at,token_hash,user_agent,last_seen_at)
     VALUES ($1,$2,$3,$4,$5,now())`,
    [id, userId, expires, sessionTokenHash(token), userAgent],
  );
  const jar = await cookies();
  jar.set(COOKIE, token, sessionCookieOptions(expires));
}

export async function replaceSession(userId: string): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    await queryRun(
      'DELETE FROM sessions_auth WHERE token_hash = $1 OR (token_hash IS NULL AND id = $2)',
      [sessionTokenHash(token), token],
    );
  }
  await createSession(userId);
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    await queryRun(
      'DELETE FROM sessions_auth WHERE token_hash = $1 OR (token_hash IS NULL AND id = $2)',
      [sessionTokenHash(token), token],
    );
  }
  jar.set(COOKIE, '', sessionCookieOptions());
  jar.set(TWO_FACTOR_COOKIE, '', sessionCookieOptions());
}

export async function createTwoFactorChallenge(userId: string): Promise<void> {
  await queryRun('DELETE FROM two_factor_challenges WHERE expires_at < now()');
  const token = randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + CHALLENGE_MINUTES * 60000);
  await queryRun(
    'INSERT INTO two_factor_challenges (id,user_id,token_hash,expires_at) VALUES ($1,$2,$3,$4)',
    [uid('2fa'), userId, sessionTokenHash(token), expires],
  );
  const jar = await cookies();
  jar.set(TWO_FACTOR_COOKIE, token, sessionCookieOptions(expires));
}

export async function getTwoFactorChallenge(): Promise<TwoFactorChallenge | null> {
  const jar = await cookies();
  const token = jar.get(TWO_FACTOR_COOKIE)?.value;
  if (!token) return null;
  const row = await queryOne<{
    id: string;
    user_id: string;
    attempts: number;
    expires_at: Date;
  }>(
    'SELECT id, user_id, attempts, expires_at FROM two_factor_challenges WHERE token_hash = $1',
    [sessionTokenHash(token)],
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() <= Date.now() || row.attempts >= TWO_FACTOR_MAX_ATTEMPTS) {
    await queryRun('DELETE FROM two_factor_challenges WHERE id = $1', [row.id]);
    return null;
  }
  return { id: row.id, userId: row.user_id, attempts: row.attempts, expiresAt: row.expires_at };
}

export async function clearTwoFactorChallenge(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(TWO_FACTOR_COOKIE)?.value;
  if (token) {
    await queryRun('DELETE FROM two_factor_challenges WHERE token_hash = $1', [sessionTokenHash(token)]);
  }
  jar.set(TWO_FACTOR_COOKIE, '', sessionCookieOptions());
}

export const getAuthUser = cache(async (): Promise<AuthUser | null> => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const tokenHash = sessionTokenHash(token);
  const row = await queryOne<{
    id: string;
    session_id: string;
    token_hash: string | null;
    name: string;
    email: string;
    expires_at: Date;
    last_seen_at: Date | null;
    email_verified: boolean;
    email_verification_required: boolean;
    totp_enabled: boolean;
    weight_unit: string;
  }>(
    `SELECT u.id, s.id AS session_id, s.token_hash, u.name, u.email, s.expires_at, s.last_seen_at,
       (u.email_verified_at IS NOT NULL) AS email_verified,
       u.email_verification_required,
       (u.totp_enabled_at IS NOT NULL) AS totp_enabled,
       u.weight_unit
     FROM sessions_auth s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1 OR (s.token_hash IS NULL AND s.id = $2)
     ORDER BY (s.token_hash = $1) DESC
     LIMIT 1`,
    [tokenHash, token],
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await queryRun('DELETE FROM sessions_auth WHERE id = $1', [row.session_id]);
    return null;
  }
  let sessionId = row.session_id;
  if (row.token_hash === null) {
    // Upgrade pre-hashing sessions in place so the raw token is not retained.
    const upgradedId = uid('sess');
    try {
      const updated = await queryRun(
        'UPDATE sessions_auth SET token_hash = $1, id = $2 WHERE id = $3 AND token_hash IS NULL',
        [tokenHash, upgradedId, row.session_id],
      );
      if (updated === 1) {
        sessionId = upgradedId;
      } else {
        const current = await queryOne<{ id: string }>(
          'SELECT id FROM sessions_auth WHERE token_hash = $1',
          [tokenHash],
        );
        if (current) sessionId = current.id;
      }
    } catch {
      const current = await queryOne<{ id: string }>(
        'SELECT id FROM sessions_auth WHERE token_hash = $1',
        [tokenHash],
      );
      if (current) sessionId = current.id;
    }
  }
  const staleCutoff = Date.now() - 5 * 60000;
  if (!row.last_seen_at || new Date(row.last_seen_at).getTime() < staleCutoff) {
    await queryRun(
      `UPDATE sessions_auth SET last_seen_at = now()
       WHERE id = $1 AND (last_seen_at IS NULL OR last_seen_at < now() - interval '5 minutes')`,
      [sessionId],
    );
  }
  return {
    id: row.id,
    sessionId,
    name: row.name,
    email: row.email,
    emailVerified: row.email_verified,
    emailVerificationRequired: row.email_verification_required,
    totpEnabled: row.totp_enabled,
    weightUnit: normalizeUnit(row.weight_unit),
  };
});

export async function requireUser(): Promise<AuthUser> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  return user;
}
