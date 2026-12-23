import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import bcrypt from 'bcryptjs';
import { queryOne, queryRun, uid } from './db';

const COOKIE = 'mitora_session';
const SESSION_DAYS = 30;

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
  name: string;
  email: string;
  emailVerified: boolean;
  emailVerificationRequired: boolean;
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
  await queryRun(
    'INSERT INTO sessions_auth (id,user_id,expires_at,token_hash) VALUES ($1,$2,$3,$4)',
    [id, userId, expires, sessionTokenHash(token)],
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
}

export async function getAuthUser(): Promise<AuthUser | null> {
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
    email_verified: boolean;
    email_verification_required: boolean;
  }>(
    `SELECT u.id, s.id AS session_id, s.token_hash, u.name, u.email, s.expires_at,
       (u.email_verified_at IS NOT NULL) AS email_verified,
       u.email_verification_required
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
  if (row.token_hash === null) {
    // Upgrade pre-hashing sessions in place so the raw token is not retained.
    try {
      await queryRun(
        'UPDATE sessions_auth SET token_hash = $1, id = $2 WHERE id = $3 AND token_hash IS NULL',
        [tokenHash, uid('sess'), row.session_id],
      );
    } catch {
      // A concurrent request may have upgraded it first; either way the cookie remains valid.
    }
  }
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    emailVerified: row.email_verified,
    emailVerificationRequired: row.email_verification_required,
  };
}

export async function requireUser(): Promise<AuthUser> {
  const user = await getAuthUser();
  if (!user) redirect('/login');
  return user;
}
