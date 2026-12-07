#!/usr/bin/env node
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import pg from 'pg';

const execFileAsync = promisify(execFile);
const { Pool } = pg;

function timestampSlug() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}_${pad(d.getHours())}-${pad(d.getMinutes())}-${pad(d.getSeconds())}`;
}

async function dumpDatabaseToFile(dbName, outFile, pgConfig) {
  const dockerContainer = process.env.PG_DOCKER_CONTAINER || 'sync2k-postgres';
  try {
    const { stdout } = await execFileAsync(
      'docker',
      ['exec', dockerContainer, 'pg_dump', '-U', pgConfig.user, '--clean', '--if-exists', '--no-owner', '--no-privileges', dbName],
      { maxBuffer: 128 * 1024 * 1024 }
    );
    await fs.writeFile(outFile, stdout, 'utf8');
    return { method: 'docker', bytes: Buffer.byteLength(stdout, 'utf8') };
  } catch (dockerErr) {
    // Fallback al binario pg_dump instalado en el host
    const env = { ...process.env, PGPASSWORD: pgConfig.password };
    const { stdout } = await execFileAsync(
      'pg_dump',
      ['-h', pgConfig.host, '-p', String(pgConfig.port), '-U', pgConfig.user, '--clean', '--if-exists', '--no-owner', '--no-privileges', dbName],
      { env, maxBuffer: 128 * 1024 * 1024 }
    );
    await fs.writeFile(outFile, stdout, 'utf8');
    return { method: 'pg_dump', bytes: Buffer.byteLength(stdout, 'utf8') };
  }
}

async function pruneOldBackups(backupsRoot, retentionDays) {
  const cutoffMs = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  const entries = await fs.readdir(backupsRoot, { withFileTypes: true }).catch(() => []);
  let removed = 0;
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const dirPath = path.join(backupsRoot, ent.name);
    const st = await fs.stat(dirPath).catch(() => null);
    if (st && st.mtimeMs < cutoffMs) {
      await fs.rm(dirPath, { recursive: true, force: true });
      removed++;
    }
  }
  return removed;
}

async function main() {
  const pgUrlRaw = process.env.SAAS_PG_URL || process.env.LOCAL_PG_URL || 'postgresql://sync2k:sync2k_secret@localhost:5432/postgres';
  const parsed = new URL(pgUrlRaw);
  const pgConfig = {
    host: parsed.hostname || 'localhost',
    port: parsed.port ? Number(parsed.port) : 5432,
    user: decodeURIComponent(parsed.username || 'sync2k'),
    password: decodeURIComponent(parsed.password || 'sync2k_secret'),
  };

  const backupsRoot = path.resolve(process.env.BACKUP_DIR || 'backups');
  const uploadsDir = path.resolve(process.env.UPLOADS_DIR || 'uploads');
  const retentionDays = Math.max(1, Number(process.env.BACKUP_RETENTION_DAYS || 14));

  const runSlug = timestampSlug();
  const runDir = path.join(backupsRoot, runSlug);
  await fs.mkdir(runDir, { recursive: true });

  const adminPool = new Pool({
    connectionString: `postgresql://${encodeURIComponent(pgConfig.user)}:${encodeURIComponent(pgConfig.password)}@${pgConfig.host}:${pgConfig.port}/postgres`,
  });

  let dbNames = [];
  try {
    const res = await adminPool.query(
      "SELECT datname FROM pg_database WHERE datistemplate = false AND datname LIKE 'sync2k%' ORDER BY datname ASC"
    );
    dbNames = res.rows.map((r) => r.datname);
  } finally {
    await adminPool.end();
  }

  const manifest = {
    created_at: new Date().toISOString(),
    databases: [],
    uploads_copied: false,
    pruned_old_backups: 0,
  };

  for (const db of dbNames) {
    const outFile = path.join(runDir, `${db}.sql`);
    const info = await dumpDatabaseToFile(db, outFile, pgConfig);
    manifest.databases.push({ name: db, file: `${db}.sql`, ...info });
    console.log(`[BACKUP] ${db} -> ${outFile} (${info.bytes} bytes via ${info.method})`);
  }

  if (fsSync.existsSync(uploadsDir)) {
    const targetUploads = path.join(runDir, 'uploads');
    await fs.cp(uploadsDir, targetUploads, { recursive: true });
    manifest.uploads_copied = true;
    console.log(`[BACKUP] uploads -> ${targetUploads}`);
  }

  manifest.pruned_old_backups = await pruneOldBackups(backupsRoot, retentionDays);
  await fs.writeFile(path.join(runDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
  console.log(`[BACKUP] Completado en ${runDir}`);
}

main().catch((err) => {
  console.error('[BACKUP] Error:', err);
  process.exit(1);
});
