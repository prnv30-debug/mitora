import fs from 'node:fs';
import path from 'node:path';
import { Pool, types, type PoolClient, type QueryResultRow } from 'pg';

// Keep DATE columns as YYYY-MM-DD strings so UI logic stays deterministic.
types.setTypeParser(1082, (v) => v);

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is not set. Point it at your Postgres instance.');
}

const normalizedConnectionString = (() => {
  try {
    const url = new URL(connectionString);
    const mode = url.searchParams.get('sslmode');
    if (mode === 'require' || mode === 'verify-ca' || mode === 'prefer') {
      url.searchParams.set('sslmode', 'verify-full');
    }
    return url.toString();
  } catch {
    return connectionString;
  }
})();

declare global {
  var __mitoraPool: Pool | undefined;
  var __mitoraSchemaReady: Promise<void> | undefined;
}

const parsedPoolMax = Math.trunc(Number(process.env.PGPOOL_MAX));

// Behind a pooler keep this small (for example 1-3 per instance); the pooler
// holds the real connections to Postgres.
export const pool =
  globalThis.__mitoraPool ??
  new Pool({
    connectionString: normalizedConnectionString,
    max: Number.isFinite(parsedPoolMax) && parsedPoolMax > 0 ? parsedPoolMax : 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  });
globalThis.__mitoraPool = pool;

pool.on('error', (err) => {
  console.error('[pg] idle client error', err.message);
});

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T[]> {
  const res = await pool.query<T>(text, params);
  return res.rows;
}

export async function queryOne<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = [],
): Promise<T | null> {
  const res = await pool.query<T>(text, params);
  return res.rows[0] ?? null;
}

export async function queryRun(text: string, params: unknown[] = []): Promise<number> {
  const res = await pool.query(text, params);
  return res.rowCount ?? 0;
}

export async function withTx<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function ensureSchema(): Promise<void> {
  if (!globalThis.__mitoraSchemaReady) {
    globalThis.__mitoraSchemaReady = (async () => {
      const sql = fs.readFileSync(path.join(process.cwd(), 'db', 'schema.sql'), 'utf8');
      await withTx(async (client) => {
        await client.query('SELECT pg_advisory_xact_lock(727001)');
        await client.query(sql);
        await client.query('DELETE FROM sessions_auth WHERE expires_at < now()');
        await client.query('DELETE FROM auth_tokens WHERE expires_at < now()');
        await client.query('DELETE FROM two_factor_challenges WHERE expires_at < now()');
        await client.query("DELETE FROM rate_limits WHERE reset_at < now() - interval '1 day'");
      });
    })().catch((err) => {
      globalThis.__mitoraSchemaReady = undefined;
      throw err;
    });
  }
  return globalThis.__mitoraSchemaReady;
}

export function uid(prefix: string): string {
  return `${prefix}_${crypto.randomUUID()}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function todayDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function inviteCode(): string {
  return crypto.randomUUID().replace(/-/g, '').slice(0, 12);
}
