import { queryRun } from './db';

export type CleanupCounts = {
  sessions: number;
  tokens: number;
  challenges: number;
  rateLimits: number;
};

// Remove rows that can no longer be used. Runs from /api/cron/cleanup,
// `npm run db:cleanup`, and on server boot.
export async function cleanupExpiredAuthData(): Promise<CleanupCounts> {
  const [sessions, tokens, challenges, rateLimits] = await Promise.all([
    queryRun('DELETE FROM sessions_auth WHERE expires_at < now()'),
    queryRun('DELETE FROM auth_tokens WHERE expires_at < now()'),
    queryRun('DELETE FROM two_factor_challenges WHERE expires_at < now()'),
    queryRun("DELETE FROM rate_limits WHERE reset_at < now() - interval '1 day'"),
  ]);
  return { sessions, tokens, challenges, rateLimits };
}
