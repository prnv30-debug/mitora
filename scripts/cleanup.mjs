import fs from 'node:fs';
import { Pool } from 'pg';

if (!process.env.DATABASE_URL && fs.existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}
const pool = new Pool({ connectionString: url, max: 1 });
try {
  const statements = [
    ['sessions', 'DELETE FROM sessions_auth WHERE expires_at < now()'],
    ['tokens', 'DELETE FROM auth_tokens WHERE expires_at < now()'],
    ['challenges', 'DELETE FROM two_factor_challenges WHERE expires_at < now()'],
    ['rate limits', "DELETE FROM rate_limits WHERE reset_at < now() - interval '1 day'"],
  ];
  const counts = {};
  for (const [name, sql] of statements) {
    const res = await pool.query(sql);
    counts[name] = res.rowCount ?? 0;
  }
  console.log('cleanup done', counts);
} finally {
  await pool.end();
}
