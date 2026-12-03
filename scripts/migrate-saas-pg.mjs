import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

const { Pool } = pg;

async function main() {
  const connectionString = process.env.LOCAL_PG_URL;
  if (!connectionString) {
    console.error('[MIGRATE-SAAS] ERROR: LOCAL_PG_URL no está definido en .env o entorno.');
    process.exit(1);
  }

  const sqlPath = path.resolve('supabase/migrations/020_saas_companies_subscriptions.sql');
  const sql = await fs.readFile(sqlPath, 'utf8');

  const pool = new Pool({
    connectionString,
    connectionTimeoutMillis: 10000,
  });

  const client = await pool.connect();
  try {
    console.log('[MIGRATE-SAAS] Conectado a PostgreSQL. Ejecutando 020_saas_companies_subscriptions.sql...');
    await client.query('BEGIN');
    await client.query(sql);
    await client.query('COMMIT');
    console.log('[MIGRATE-SAAS] Migración ejecutada exitosamente.');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[MIGRATE-SAAS] Error ejecutando migración:', err);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main();
