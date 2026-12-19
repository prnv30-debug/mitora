import fs from 'node:fs';
import path from 'node:path';
import { Pool } from 'pg';

if (!process.env.DATABASE_URL && fs.existsSync('.env.local')) {
  process.loadEnvFile('.env.local');
}
const url = process.env.DATABASE_URL;
if (!url) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}
const sql = fs.readFileSync(path.join(process.cwd(), 'db', 'schema.sql'), 'utf8');
const pool = new Pool({ connectionString: url, max: 1 });
try {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(727001)');
    await client.query(sql);
    await client.query('COMMIT');
    console.log('schema up to date');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
