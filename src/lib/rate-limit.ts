import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { queryOne, queryRun } from "./db";

export type RateResult = { ok: true } | { ok: false; retryInSec: number };

// Fallback when Postgres is unreachable so a DB hiccup cannot disable login
// throttling entirely (per serverless instance).
const memory = new Map<string, { count: number; resetAt: number }>();
let nextCleanupAt = 0;

async function maybeCleanupRateLimits(): Promise<void> {
  const now = Date.now();
  if (now < nextCleanupAt) return;
  nextCleanupAt = now + 5 * 60_000;
  try {
    await queryRun("DELETE FROM rate_limits WHERE reset_at < now() - interval '1 day'");
  } catch {
    // The fallback limiter still works while Postgres is unavailable.
  }
}

function memoryRate(key: string, limit: number, windowSec: number): RateResult {
  const now = Date.now();
  if (memory.size >= 5000) {
    for (const [k, b] of memory) if (b.resetAt <= now) memory.delete(k);
    while (memory.size >= 5000) {
      const oldest = memory.keys().next().value;
      if (!oldest) break;
      memory.delete(oldest);
    }
  }
  const b = memory.get(key);
  if (!b || b.resetAt <= now) {
    memory.set(key, { count: 1, resetAt: now + windowSec * 1000 });
    return { ok: true };
  }
  if (b.count >= limit) {
    return { ok: false, retryInSec: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
  }
  b.count += 1;
  return { ok: true };
}

/**
 * Atomic, cross-instance rate limit stored in Postgres. Keys are hashed before
 * storage so IPs and emails are not kept in the database in the clear.
 */
export async function rateLimitDb(key: string, limit: number, windowSec: number): Promise<RateResult> {
  void maybeCleanupRateLimits();
  const hashed = createHash("sha256").update(key).digest("hex");
  try {
    const row = await queryOne<{ count: number; reset_at: Date; retry_ms: number }>(
      `INSERT INTO rate_limits (key, count, reset_at)
       VALUES ($1, 1, now() + make_interval(secs => $2))
       ON CONFLICT (key) DO UPDATE SET
         count = CASE WHEN rate_limits.reset_at <= now() THEN 1 ELSE rate_limits.count + 1 END,
         reset_at = CASE WHEN rate_limits.reset_at <= now()
           THEN now() + make_interval(secs => $2)
           ELSE rate_limits.reset_at END
       RETURNING count, reset_at,
         EXTRACT(EPOCH FROM (reset_at - now())) * 1000 AS retry_ms`,
      [hashed, windowSec],
    );
    if (!row) return memoryRate(hashed, limit, windowSec);
    if (row.count > limit) {
      return { ok: false, retryInSec: Math.max(1, Math.ceil(Number(row.retry_ms) / 1000)) };
    }
    return { ok: true };
  } catch {
    return memoryRate(hashed, limit, windowSec);
  }
}

export async function cleanupRateLimits(): Promise<void> {
  await queryRun("DELETE FROM rate_limits WHERE reset_at < now() - interval '1 day'");
}

function cleanIp(value: string | null): string {
  if (!value) return "";
  const first = value.split(",")[0]?.trim() ?? "";
  if (!first || first.length > 128 || /[\r\n]/.test(first)) return "";
  return first;
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  // Vercel overwrites these headers at its edge; prefer the direct-client
  // header so an upstream proxy cannot smuggle a different rate-limit key.
  const direct = cleanIp(h.get("x-vercel-forwarded-for")) || cleanIp(h.get("x-real-ip"));
  if (direct) return direct;
  const forwarded = cleanIp(h.get("x-forwarded-for"));
  if (forwarded) return forwarded;
  return "unknown";
}
