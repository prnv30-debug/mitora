import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import bcrypt from 'bcryptjs';
import { queryOne, queryRun, uid } from './db';

const COOKIE = 'mitora_session';
const SESSION_DAYS = 30;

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
  const id = uid('sess');
  const expires = new Date(Date.now() + SESSION_DAYS * 86400000);
  await queryRun('INSERT INTO sessions_auth (id,user_id,expires_at) VALUES ($1,$2,$3)', [id, userId, expires]);
  const jar = await cookies();
  jar.set(COOKIE, id, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires,
    priority: 'high',
  });
}

export async function replaceSession(userId: string): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await queryRun('DELETE FROM sessions_auth WHERE id = $1', [token]);
  await createSession(userId);
}

export async function destroySession(): Promise<void> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) {
    await queryRun('DELETE FROM sessions_auth WHERE id = $1', [token]);
  }
  jar.set(COOKIE, '', { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 0 });
}

export async function getAuthUser(): Promise<AuthUser | null> {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  const row = await queryOne<{
    id: string;
    name: string;
    email: string;
    expires_at: Date;
    email_verified: boolean;
    email_verification_required: boolean;
  }>(
    `SELECT u.id, u.name, u.email, s.expires_at,
       (u.email_verified_at IS NOT NULL) AS email_verified,
       u.email_verification_required
     FROM sessions_auth s JOIN users u ON u.id = s.user_id
     WHERE s.id = $1`,
    [token],
  );
  if (!row) return null;
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await queryRun('DELETE FROM sessions_auth WHERE id = $1', [token]);
    return null;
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
