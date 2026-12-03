import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';

const { Pool } = pg;

function parseEnvFileLastWins(raw) {
  const result = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

function normalizeStringArray(val) {
  if (!val) return [];
  if (Array.isArray(val)) {
    return val.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof val === 'string') {
    const s = val.trim();
    if (!s) return [];
    if (s.startsWith('[') && s.endsWith(']')) {
      try {
        const parsed = JSON.parse(s);
        if (Array.isArray(parsed)) return parsed.map((v) => String(v).trim()).filter(Boolean);
      } catch {}
    }
    return s
      .replace(/^\{|\}$/g, '')
      .split(',')
      .map((v) => v.replace(/^["']|["']$/g, '').trim())
      .filter(Boolean);
  }
  return [];
}

const CLIENT_DDL_ONLY = `
CREATE EXTENSION IF NOT EXISTS "pgcrypto";
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS profiles (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name     TEXT        NOT NULL,
  email         TEXT        NOT NULL UNIQUE,
  password_hash TEXT,
  profit_user   TEXT,
  profit_pass   TEXT,
  theme_config  JSONB       DEFAULT NULL,
  active        BOOLEAN     NOT NULL DEFAULT true,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  synced_at     TIMESTAMPTZ,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS roles (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name          TEXT        NOT NULL UNIQUE,
  permissions   JSONB       NOT NULL DEFAULT '{}'::jsonb,
  branch_ids    UUID[]      NOT NULL DEFAULT '{}',
  warehouse_ids TEXT[]      NOT NULL DEFAULT '{}',
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id     UUID        NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  role_id     UUID        NOT NULL REFERENCES roles(id)    ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role_id)
);

CREATE TABLE IF NOT EXISTS branches (
  id                    UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  TEXT        NOT NULL,
  business_name         TEXT,
  rif                   TEXT,
  address               TEXT,
  phone                 TEXT,
  logo_url              TEXT,
  latitude              DOUBLE PRECISION,
  longitude             DOUBLE PRECISION,
  agent_url             TEXT,
  agent_token           TEXT        NOT NULL DEFAULT gen_random_uuid()::text,
  profit_branch_codes   JSONB       DEFAULT '[]'::jsonb,
  profit_server_id      TEXT,
  local_dns_alias       TEXT,
  default_warehouse     TEXT,
  default_seller        TEXT        DEFAULT '01',
  allow_decimals_units  TEXT[]      DEFAULT '{}',
  sql_config            JSONB       DEFAULT '{}'::jsonb,
  active                BOOLEAN     NOT NULL DEFAULT true,
  sort_order            INTEGER     NOT NULL DEFAULT 0,
  updated_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS printers (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT        NOT NULL,
  ip_address  TEXT        NOT NULL,
  port        INTEGER     NOT NULL DEFAULT 9100,
  branch_id   UUID        NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  sublines    TEXT[]      NOT NULL DEFAULT '{}',
  is_active   BOOLEAN     NOT NULL DEFAULT true,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS audit_log (
  id          BIGSERIAL   PRIMARY KEY,
  user_id     UUID        REFERENCES profiles(id) ON DELETE SET NULL,
  user_email  TEXT,
  action      TEXT        NOT NULL,
  module      TEXT        NOT NULL,
  record_id   TEXT,
  old_data    JSONB,
  new_data    JSONB,
  metadata    JSONB,
  branch_id   UUID        REFERENCES branches(id) ON DELETE SET NULL,
  source      TEXT        NOT NULL DEFAULT 'local',
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS system_settings (
  id              BIGSERIAL   PRIMARY KEY,
  app_name        TEXT        NOT NULL DEFAULT 'Sync2K',
  app_title       TEXT        NOT NULL DEFAULT 'Sync2K | Gestión Inteligente',
  app_logo_url    TEXT        NOT NULL DEFAULT '/logo.png',
  app_logo_width  INTEGER     NOT NULL DEFAULT 200,
  primary_color   TEXT        NOT NULL DEFAULT '#3b82f6',
  footer_text     TEXT        NOT NULL DEFAULT '© 2026 Sync2K. Todos los Derechos Reservados.',
  pwa_enabled     BOOLEAN     NOT NULL DEFAULT true,
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS global_consecutivos (
  tipo        VARCHAR(50) PRIMARY KEY,
  prox_n      BIGINT      NOT NULL,
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS api_integrations (
  id                TEXT        PRIMARY KEY,
  provider          TEXT,
  category          TEXT,
  name              TEXT,
  description       TEXT,
  environment       TEXT,
  base_url          TEXT,
  is_active         BOOLEAN     NOT NULL DEFAULT false,
  credentials       JSONB       NOT NULL DEFAULT '{}'::jsonb,
  options           JSONB       NOT NULL DEFAULT '{}'::jsonb,
  last_tested_at    TIMESTAMPTZ,
  last_test_status  TEXT,
  last_test_message TEXT,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS local_sessions (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID        NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  token_hash  TEXT        NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  branch_id   UUID        REFERENCES branches(id),
  ip_address  TEXT,
  user_agent  TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sync_log (
  id              BIGSERIAL   PRIMARY KEY,
  direction       TEXT        NOT NULL,
  status          TEXT        NOT NULL,
  tables_synced   TEXT[],
  records_synced  INTEGER     DEFAULT 0,
  error_msg       TEXT,
  started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_profiles_email       ON profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_active      ON profiles(active);
CREATE INDEX IF NOT EXISTS idx_roles_name           ON roles(name);
CREATE INDEX IF NOT EXISTS idx_user_roles_user      ON user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role      ON user_roles(role_id);
CREATE INDEX IF NOT EXISTS idx_branches_active      ON branches(active);
CREATE INDEX IF NOT EXISTS idx_printers_branch      ON printers(branch_id);
CREATE INDEX IF NOT EXISTS idx_audit_created        ON audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_module_date    ON audit_log(module, created_at DESC);

CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated ON profiles;
CREATE TRIGGER trg_profiles_updated BEFORE UPDATE ON profiles FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS trg_roles_updated ON roles;
CREATE TRIGGER trg_roles_updated BEFORE UPDATE ON roles FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS trg_branches_updated ON branches;
CREATE TRIGGER trg_branches_updated BEFORE UPDATE ON branches FOR EACH ROW EXECUTE FUNCTION update_updated_at();

CREATE OR REPLACE FUNCTION get_merged_permissions(p_user_id UUID)
RETURNS JSONB LANGUAGE plpgsql STABLE AS $$
DECLARE
  result JSONB;
BEGIN
  SELECT COALESCE(jsonb_object_agg(key, perms), '{}')
  INTO result
  FROM (
    SELECT
      key,
      jsonb_build_object(
        'read',      bool_or(COALESCE((value->>'read')::boolean,      false)),
        'create',    bool_or(COALESCE((value->>'create')::boolean,    false)),
        'update',    bool_or(COALESCE((value->>'update')::boolean,    false)),
        'delete',    bool_or(COALESCE((value->>'delete')::boolean,    false)),
        'void',      bool_or(COALESCE((value->>'void')::boolean,      false)),
        'others',    bool_or(COALESCE((value->>'others')::boolean,    false)),
        'authorize', bool_or(COALESCE((value->>'authorize')::boolean, false))
      ) AS perms
    FROM user_roles ur
    JOIN roles r ON r.id = ur.role_id
    CROSS JOIN LATERAL jsonb_each(r.permissions)
    WHERE ur.user_id = p_user_id
    GROUP BY key
  ) aggregated;
  RETURN COALESCE(result, '{}'::jsonb);
END;
$$;

CREATE OR REPLACE FUNCTION log_action(
  p_user_id    UUID,
  p_user_email TEXT,
  p_action     TEXT,
  p_module     TEXT,
  p_record_id  TEXT    DEFAULT NULL,
  p_old_data   JSONB   DEFAULT NULL,
  p_new_data   JSONB   DEFAULT NULL,
  p_branch_id  UUID    DEFAULT NULL,
  p_source     TEXT    DEFAULT 'local'
) RETURNS BIGINT LANGUAGE plpgsql AS $$
DECLARE
  v_id BIGINT;
BEGIN
  INSERT INTO audit_log (
    user_id, user_email, action, module,
    record_id, old_data, new_data, branch_id, source
  )
  VALUES (
    p_user_id, p_user_email, p_action, p_module,
    p_record_id, p_old_data, p_new_data, p_branch_id, p_source
  )
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

DROP VIEW IF EXISTS profile_complete;
CREATE OR REPLACE VIEW profile_complete AS
SELECT
  p.id,
  p.full_name,
  p.email,
  p.active,
  p.profit_user,
  p.profit_pass,
  p.theme_config,
  p.updated_at,
  p.synced_at,
  get_merged_permissions(p.id) AS permissions,
  COALESCE(
    (
      SELECT jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name))
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      WHERE ur.user_id = p.id
    ),
    '[]'::jsonb
  ) AS roles,
  COALESCE(
    (
      SELECT jsonb_agg(DISTINCT jsonb_build_object(
        'id',                   b.id,
        'name',                 b.name,
        'business_name',        b.business_name,
        'rif',                  b.rif,
        'address',              b.address,
        'phone',                b.phone,
        'logo_url',             b.logo_url,
        'agent_url',            b.agent_url,
        'agent_token',          b.agent_token,
        'profit_branch_codes',  b.profit_branch_codes,
        'sql_config',           b.sql_config,
        'profit_server_id',     b.profit_server_id,
        'local_dns_alias',      b.local_dns_alias,
        'default_warehouse',    b.default_warehouse,
        'default_seller',       b.default_seller,
        'allow_decimals_units', b.allow_decimals_units
      ))
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      JOIN branches b ON (
        (r.branch_ids IS NULL OR cardinality(r.branch_ids) = 0)
        OR b.id = ANY(r.branch_ids)
      )
      WHERE ur.user_id = p.id AND b.active = true
    ),
    '[]'::jsonb
  ) AS allowed_branches,
  COALESCE(
    (
      SELECT array_agg(DISTINCT wid ORDER BY wid)
      FROM user_roles ur
      JOIN roles r ON r.id = ur.role_id
      CROSS JOIN LATERAL unnest(r.warehouse_ids) AS wid
      WHERE ur.user_id = p.id
    ),
    '{}'::text[]
  ) AS allowed_warehouses
FROM profiles p;
`;

async function main() {
  const envPath = path.resolve('c:/Users/sistemas_02/Desktop/DEV/sync2k/.env');
  const rawEnv = await fs.readFile(envPath, 'utf8');
  const parsed = parseEnvFileLastWins(rawEnv);

  const localPgUrl = process.env.TARGET_PG_URL || parsed.LOCAL_PG_URL;
  const supabaseUrl = process.env.SOURCE_SUPABASE_URL || parsed.PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.SOURCE_SUPABASE_KEY || parsed.SUPABASE_SERVICE_ROLE_KEY;
  const targetDbName = (process.env.TARGET_DB_NAME || 'sync2k_galpe').trim().toLowerCase();
  const targetCompanyCode = (process.env.TARGET_COMPANY_CODE || 'galpe').trim().toLowerCase();
  const clearAllCompanies = process.env.CLEAR_ALL_COMPANIES === 'true';
  const dropTargetDb = process.env.DROP_TARGET_DB === 'true';

  if (!/^[a-z][a-z0-9_]{1,62}$/.test(targetDbName)) {
    throw new Error(`TARGET_DB_NAME inválido: ${targetDbName}`);
  }

  if (!localPgUrl || !supabaseUrl || !supabaseKey) {
    throw new Error('Faltan LOCAL_PG_URL, PUBLIC_SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY');
  }

  const masterPool = new Pool({ connectionString: localPgUrl, connectionTimeoutMillis: 10000 });
  const targetDbUrl = new URL(localPgUrl);
  targetDbUrl.pathname = `/${targetDbName}`;
  let galpePool = null;

  const supabase = createClient(supabaseUrl, supabaseKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    console.log('[MIGRATE-GALPE] 1. Aplicando migración 021 en BD maestra...');
    const mig021 = await fs.readFile(
      path.resolve('c:/Users/sistemas_02/Desktop/DEV/sync2k/supabase/migrations/021_company_database_provisioning.sql'),
      'utf8'
    );
    await masterPool.query(mig021);

    if (clearAllCompanies) {
      console.log('[MIGRATE-GALPE] 1b. Eliminando todas las empresas previas en BD maestra...');
      await masterPool.query(`DELETE FROM companies`);
    }

    console.log(`[MIGRATE-GALPE] 2. Verificando/creando BD dedicada "${targetDbName}"...`);
    if (dropTargetDb) {
      await masterPool.query(
        `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
        [targetDbName]
      );
      await masterPool.query(`DROP DATABASE IF EXISTS "${targetDbName}"`);
    }

    const dbCheck = await masterPool.query(`SELECT 1 FROM pg_database WHERE datname = $1 LIMIT 1`, [targetDbName]);
    if ((dbCheck.rowCount ?? 0) === 0) {
      await masterPool.query(`CREATE DATABASE "${targetDbName}"`);
    }

    galpePool = new Pool({ connectionString: targetDbUrl.toString(), connectionTimeoutMillis: 10000 });

    console.log(`[MIGRATE-GALPE] 3. Aplicando esquema completo del cliente en "${targetDbName}"...`);
    await galpePool.query(CLIENT_DDL_ONLY);

    console.log('[MIGRATE-GALPE] 4. Descargando datos reales de Galpe desde Supabase...');
    const [rolesRes, profilesRes, userRolesRes, branchesRes, printersRes, settingsRes, consRes] = await Promise.all([
      supabase.from('roles').select('*').limit(5000),
      supabase.from('profiles').select('*').limit(5000),
      supabase.from('user_roles').select('*').limit(5000),
      supabase.from('branches').select('*').limit(5000),
      supabase.from('printers').select('*').limit(5000),
      supabase.from('system_settings').select('*').limit(100),
      supabase.from('global_consecutivos').select('*').limit(500),
    ]);

    for (const [label, r] of [
      ['roles', rolesRes],
      ['profiles', profilesRes],
      ['user_roles', userRolesRes],
      ['branches', branchesRes],
      ['printers', printersRes],
      ['system_settings', settingsRes],
      ['global_consecutivos', consRes],
    ]) {
      if (r.error) {
        throw new Error(`Error leyendo "${label}" desde Supabase: ${r.error.message}`);
      }
    }

    const integRes = await supabase.from('api_integrations').select('*').limit(500);
    const auditRes = await supabase
      .from('audit_log')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);

    const roles = rolesRes.data || [];
    const profiles = profilesRes.data || [];
    const userRoles = userRolesRes.data || [];
    const branches = branchesRes.data || [];
    const printers = printersRes.data || [];
    const settings = settingsRes.data || [];
    const consecutivos = consRes.data || [];
    const integrations = integRes.error ? [] : (integRes.data || []);
    const auditLogs = auditRes.error ? [] : (auditRes.data || []);

    console.log('[MIGRATE-GALPE] 5. Insertando registros en "sync2k_galpe"...');
    const galpeClient = await galpePool.connect();
    const roleIds = new Set();
    const profileIds = new Set();
    const branchIds = new Set();

    try {
      await galpeClient.query('BEGIN');

      for (const r of roles) {
        roleIds.add(String(r.id));
        await galpeClient.query(
          `INSERT INTO roles (id, name, permissions, branch_ids, warehouse_ids, updated_at, created_at)
           VALUES ($1, $2, $3::jsonb, $4::uuid[], $5::text[], COALESCE($6, now()), COALESCE($7, now()))
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             permissions = EXCLUDED.permissions,
             branch_ids = EXCLUDED.branch_ids,
             warehouse_ids = EXCLUDED.warehouse_ids,
             updated_at = EXCLUDED.updated_at`,
          [
            r.id,
            r.name,
            JSON.stringify(r.permissions ?? {}),
            normalizeStringArray(r.branch_ids),
            normalizeStringArray(r.warehouse_ids),
            r.updated_at || null,
            r.created_at || null,
          ]
        );
      }

      for (const p of profiles) {
        profileIds.add(String(p.id));
        await galpeClient.query(
          `INSERT INTO profiles (
             id, full_name, email, password_hash, profit_user, profit_pass,
             theme_config, active, updated_at, synced_at, created_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, COALESCE($9, now()), $10, COALESCE($11, now()))
           ON CONFLICT (id) DO UPDATE SET
             full_name = EXCLUDED.full_name,
             email = EXCLUDED.email,
             password_hash = COALESCE(EXCLUDED.password_hash, profiles.password_hash),
             profit_user = EXCLUDED.profit_user,
             profit_pass = EXCLUDED.profit_pass,
             theme_config = EXCLUDED.theme_config,
             active = EXCLUDED.active,
             updated_at = EXCLUDED.updated_at`,
          [
            p.id,
            p.full_name || p.email || 'Usuario',
            p.email,
            p.password_hash || null,
            p.profit_user || null,
            p.profit_pass || null,
            p.theme_config ? JSON.stringify(p.theme_config) : null,
            p.active ?? true,
            p.updated_at || null,
            p.synced_at || null,
            p.created_at || null,
          ]
        );
      }

      let urCount = 0;
      for (const ur of userRoles) {
        if (!profileIds.has(String(ur.user_id)) || !roleIds.has(String(ur.role_id))) continue;
        await galpeClient.query(
          `INSERT INTO user_roles (user_id, role_id, assigned_at)
           VALUES ($1, $2, COALESCE($3, now()))
           ON CONFLICT (user_id, role_id) DO NOTHING`,
          [ur.user_id, ur.role_id, ur.assigned_at || null]
        );
        urCount++;
      }

      for (const b of branches) {
        branchIds.add(String(b.id));
        await galpeClient.query(
          `INSERT INTO branches (
             id, name, business_name, rif, address, phone, logo_url, latitude, longitude,
             agent_url, agent_token, profit_branch_codes, profit_server_id, local_dns_alias,
             default_warehouse, default_seller, allow_decimals_units, sql_config,
             active, sort_order, updated_at, created_at
           )
           VALUES (
             $1, $2, $3, $4, $5, $6, $7, $8, $9,
             $10, COALESCE(NULLIF($11, ''), gen_random_uuid()::text), $12::jsonb, $13, $14,
             $15, COALESCE($16, '01'), $17::text[], $18::jsonb,
             $19, COALESCE($20, 0), COALESCE($21, now()), COALESCE($22, now())
           )
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             business_name = EXCLUDED.business_name,
             rif = EXCLUDED.rif,
             address = EXCLUDED.address,
             phone = EXCLUDED.phone,
             logo_url = EXCLUDED.logo_url,
             latitude = EXCLUDED.latitude,
             longitude = EXCLUDED.longitude,
             agent_url = EXCLUDED.agent_url,
             agent_token = EXCLUDED.agent_token,
             profit_branch_codes = EXCLUDED.profit_branch_codes,
             profit_server_id = EXCLUDED.profit_server_id,
             local_dns_alias = EXCLUDED.local_dns_alias,
             default_warehouse = EXCLUDED.default_warehouse,
             default_seller = EXCLUDED.default_seller,
             allow_decimals_units = EXCLUDED.allow_decimals_units,
             sql_config = EXCLUDED.sql_config,
             active = EXCLUDED.active,
             sort_order = EXCLUDED.sort_order,
             updated_at = EXCLUDED.updated_at`,
          [
            b.id,
            b.name,
            b.business_name || null,
            b.rif || null,
            b.address || null,
            b.phone || null,
            b.logo_url || null,
            b.latitude ?? null,
            b.longitude ?? null,
            b.agent_url || null,
            b.agent_token || '',
            JSON.stringify(b.profit_branch_codes ?? []),
            b.profit_server_id || null,
            b.local_dns_alias || null,
            b.default_warehouse || null,
            b.default_seller || '01',
            normalizeStringArray(b.allow_decimals_units),
            JSON.stringify(b.sql_config ?? {}),
            b.active ?? true,
            b.sort_order ?? 0,
            b.updated_at || null,
            b.created_at || null,
          ]
        );
      }

      let prCount = 0;
      for (const pr of printers) {
        if (!branchIds.has(String(pr.branch_id))) continue;
        await galpeClient.query(
          `INSERT INTO printers (id, name, ip_address, port, branch_id, sublines, is_active, created_at)
           VALUES ($1, $2, $3, COALESCE($4, 9100), $5, $6::text[], COALESCE($7, true), COALESCE($8, now()))
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             ip_address = EXCLUDED.ip_address,
             port = EXCLUDED.port,
             branch_id = EXCLUDED.branch_id,
             sublines = EXCLUDED.sublines,
             is_active = EXCLUDED.is_active`,
          [
            pr.id,
            pr.name,
            pr.ip_address,
            pr.port ?? 9100,
            pr.branch_id,
            normalizeStringArray(pr.sublines),
            pr.is_active ?? true,
            pr.created_at || null,
          ]
        );
        prCount++;
      }

      for (const s of settings) {
        await galpeClient.query(
          `INSERT INTO system_settings (
             id, app_name, app_title, app_logo_url, app_logo_width,
             primary_color, footer_text, pwa_enabled, updated_at, created_at
           )
           VALUES ($1, $2, $3, $4, COALESCE($5, 200), $6, $7, COALESCE($8, true), COALESCE($9, now()), COALESCE($10, now()))
           ON CONFLICT (id) DO UPDATE SET
             app_name = EXCLUDED.app_name,
             app_title = EXCLUDED.app_title,
             app_logo_url = EXCLUDED.app_logo_url,
             app_logo_width = EXCLUDED.app_logo_width,
             primary_color = EXCLUDED.primary_color,
             footer_text = EXCLUDED.footer_text,
             pwa_enabled = EXCLUDED.pwa_enabled,
             updated_at = EXCLUDED.updated_at`,
          [
            s.id ?? 1,
            s.app_name || 'GalpeApp',
            s.app_title || 'GalpeApp | Gestión Inteligente',
            s.app_logo_url || '/logo.png',
            s.app_logo_width ?? 200,
            s.primary_color || '#3b82f6',
            s.footer_text || '© 2026 GalpeApp. Todos los Derechos Reservados.',
            s.pwa_enabled ?? true,
            s.updated_at || null,
            s.created_at || null,
          ]
        );
      }
      await galpeClient.query(
        `SELECT setval(pg_get_serial_sequence('system_settings', 'id'), GREATEST(COALESCE((SELECT MAX(id) FROM system_settings), 1), 1))`
      );

      for (const c of consecutivos) {
        await galpeClient.query(
          `INSERT INTO global_consecutivos (tipo, prox_n, updated_at)
           VALUES ($1, $2, COALESCE($3, now()))
           ON CONFLICT (tipo) DO UPDATE SET
             prox_n = EXCLUDED.prox_n,
             updated_at = EXCLUDED.updated_at`,
          [c.tipo, Number(c.prox_n ?? 1), c.updated_at || null]
        );
      }

      for (const ig of integrations) {
        await galpeClient.query(
          `INSERT INTO api_integrations (
             id, provider, category, name, description, environment, base_url,
             is_active, credentials, options, last_tested_at, last_test_status,
             last_test_message, updated_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, COALESCE($8, false), $9::jsonb, $10::jsonb, $11, $12, $13, COALESCE($14, now()))
           ON CONFLICT (id) DO UPDATE SET
             provider = EXCLUDED.provider,
             category = EXCLUDED.category,
             name = EXCLUDED.name,
             description = EXCLUDED.description,
             environment = EXCLUDED.environment,
             base_url = EXCLUDED.base_url,
             is_active = EXCLUDED.is_active,
             credentials = EXCLUDED.credentials,
             options = EXCLUDED.options,
             last_tested_at = EXCLUDED.last_tested_at,
             last_test_status = EXCLUDED.last_test_status,
             last_test_message = EXCLUDED.last_test_message,
             updated_at = EXCLUDED.updated_at`,
          [
            ig.id,
            ig.provider || ig.id,
            ig.category || null,
            ig.name || ig.id,
            ig.description || null,
            ig.environment || 'sandbox',
            ig.base_url || '',
            ig.is_active ?? false,
            JSON.stringify(ig.credentials ?? {}),
            JSON.stringify(ig.options ?? {}),
            ig.last_tested_at || null,
            ig.last_test_status || null,
            ig.last_test_message || null,
            ig.updated_at || null,
          ]
        );
      }

      for (const a of auditLogs) {
        await galpeClient.query(
          `INSERT INTO audit_log (
             id, user_id, user_email, action, module, record_id,
             old_data, new_data, metadata, branch_id, source, created_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9::jsonb, $10, COALESCE($11, 'cloud'), COALESCE($12, now()))
           ON CONFLICT (id) DO NOTHING`,
          [
            a.id,
            a.user_id && profileIds.has(String(a.user_id)) ? a.user_id : null,
            a.user_email || null,
            a.action || 'VIEW',
            a.module || 'system',
            a.record_id || null,
            a.old_data ? JSON.stringify(a.old_data) : null,
            a.new_data ? JSON.stringify(a.new_data) : null,
            a.metadata ? JSON.stringify(a.metadata) : null,
            a.branch_id && branchIds.has(String(a.branch_id)) ? a.branch_id : null,
            a.source || 'cloud',
            a.created_at || null,
          ]
        );
      }
      await galpeClient.query(
        `SELECT setval(pg_get_serial_sequence('audit_log', 'id'), GREATEST(COALESCE((SELECT MAX(id) FROM audit_log), 1), 1))`
      );

      await galpeClient.query('COMMIT');

      console.log('[MIGRATE-GALPE] 6. Registrando a Galpe en BD maestra (sync2k-admin)...');
      const mainSettings = settings[0] || {};
      const sortedBranches = [...branches].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
      const mainBranch = sortedBranches.find((b) => b.active) || sortedBranches[0] || {};

      const galpeName = (process.env.TARGET_COMPANY_NAME || '').trim() || mainSettings.app_name || 'Galpe';
      const galpeRes = await masterPool.query(
        `INSERT INTO companies (
           code, name, business_name, rif, phone, address, logo_url,
           primary_color, app_title, footer_text, status, is_platform_owner,
           db_name, db_port, db_provisioned, db_provisioned_at,
           agent_url, agent_token
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'active', false, $11, 5432, true, now(), $12, $13)
         ON CONFLICT (code) DO UPDATE SET
           name = EXCLUDED.name,
           business_name = COALESCE(EXCLUDED.business_name, companies.business_name),
           rif = COALESCE(EXCLUDED.rif, companies.rif),
           phone = COALESCE(EXCLUDED.phone, companies.phone),
           address = COALESCE(EXCLUDED.address, companies.address),
           logo_url = COALESCE(EXCLUDED.logo_url, companies.logo_url),
           primary_color = COALESCE(EXCLUDED.primary_color, companies.primary_color),
           app_title = COALESCE(EXCLUDED.app_title, companies.app_title),
           footer_text = COALESCE(EXCLUDED.footer_text, companies.footer_text),
           db_name = EXCLUDED.db_name,
           db_provisioned = true,
           db_provisioned_at = now(),
           agent_url = COALESCE(EXCLUDED.agent_url, companies.agent_url),
           agent_token = COALESCE(EXCLUDED.agent_token, companies.agent_token),
           updated_at = now()
         RETURNING id`,
        [
          targetCompanyCode,
          galpeName,
          mainBranch.business_name || galpeName,
          mainBranch.rif || null,
          mainBranch.phone || null,
          mainBranch.address || null,
          mainSettings.app_logo_url || mainBranch.logo_url || null,
          mainSettings.primary_color || '#3b82f6',
          mainSettings.app_title || `${galpeName} | Gestión Inteligente`,
          mainSettings.footer_text || null,
          targetDbName,
          mainBranch.agent_url || null,
          mainBranch.agent_token || null,
        ]
      );

      const galpeCompanyId = galpeRes.rows[0].id;
      const subCheck = await masterPool.query(
        `SELECT 1 FROM company_subscriptions WHERE company_id = $1 LIMIT 1`,
        [galpeCompanyId]
      );
      if ((subCheck.rowCount ?? 0) === 0) {
        const entPlan = await masterPool.query(
          `SELECT id, grace_days FROM subscription_plans WHERE code = 'enterprise' LIMIT 1`
        );
        if ((entPlan.rowCount ?? 0) > 0) {
          await masterPool.query(
            `INSERT INTO company_subscriptions (
               company_id, plan_id, billing_cycle, status, starts_at, ends_at, grace_days, auto_block, notes
             )
             VALUES ($1, $2, 'yearly', 'active', now(), now() + INTERVAL '365 days', $3, false, $4)`,
            [galpeCompanyId, entPlan.rows[0].id, Number(entPlan.rows[0].grace_days ?? 7), `Suscripción inicial migrada para ${galpeName}`]
          );
        }
      }

      console.log('=== RESUMEN MIGRACIÓN GALPE ===');
      console.log(`Origen Supabase:         ${supabaseUrl}`);
      console.log(`Roles migrados:          ${roles.length}`);
      console.log(`Usuarios migrados:       ${profiles.length}`);
      console.log(`Asignaciones user_roles: ${urCount}`);
      console.log(`Sucursales migradas:     ${branches.length}`);
      console.log(`Impresoras migradas:     ${prCount}`);
      console.log(`Ajustes sistema:         ${settings.length}`);
      console.log(`Consecutivos globales:   ${consecutivos.length}`);
      console.log(`Integraciones API:       ${integrations.length}`);
      console.log(`Registros auditoría:     ${auditLogs.length}`);
      console.log(`BD dedicada lista:       ${targetDbName}`);
      console.log(`Empresa registrada:      ${targetCompanyCode}`);
    } catch (err) {
      await galpeClient.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      galpeClient.release();
    }
  } finally {
    await Promise.all([masterPool.end().catch(() => {}), galpePool ? galpePool.end().catch(() => {}) : Promise.resolve()]);
  }
}

main().catch((err) => {
  console.error('[MIGRATE-GALPE] ERROR:', err?.message || err);
  process.exit(1);
});
