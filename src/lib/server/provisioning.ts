import pg from 'pg';
import bcrypt from 'bcryptjs';
import { env } from '$env/dynamic/private';
import {
  clearTenantResolverCache,
  closeTenantPoolByDbName,
  getActiveTenant,
  getSaasPool,
  querySaasDb,
} from '$lib/server/local-db';

const { Pool } = pg;

export interface ClientDbInspection {
  dbName: string;
  exists: boolean;
  reachable: boolean;
  error: string | null;
  branchesCount: number;
  usersCount: number;
  rolesCount: number;
  printersCount: number;
  integrationsCount: number;
  systemSettings: {
    app_name: string;
    app_title: string;
    primary_color: string;
    logo_url: string;
  } | null;
  branches: Array<{
    id: string;
    name: string;
    agent_url: string | null;
    profit_server_id: string | null;
    active: boolean;
  }>;
}

export function sanitizeDbName(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');

  if (!cleaned) {
    throw new Error('Nombre de base de datos inválido.');
  }

  const prefixed = cleaned.startsWith('sync2k_') ? cleaned : `sync2k_${cleaned}`;
  const truncated = prefixed.slice(0, 63);
  if (!/^[a-z][a-z0-9_]{1,62}$/.test(truncated)) {
    throw new Error('El nombre de base de datos solo puede contener letras minúsculas, números y guión bajo.');
  }
  return truncated;
}

export function buildClientDbUrl(
  dbName: string,
  hostOverride?: string | null,
  portOverride?: number | null
): string {
  const baseStr = env.SAAS_PG_URL || env.LOCAL_PG_URL || process.env.SAAS_PG_URL || process.env.LOCAL_PG_URL;
  if (!baseStr) {
    throw new Error('SAAS_PG_URL / LOCAL_PG_URL no está definido en las variables de entorno.');
  }
  const safeDb = sanitizeDbName(dbName);
  const url = new URL(baseStr);
  url.pathname = `/${safeDb}`;
  if (hostOverride && hostOverride.trim()) {
    url.hostname = hostOverride.trim();
  }
  if (portOverride && Number.isFinite(portOverride) && portOverride > 0) {
    url.port = String(Math.trunc(portOverride));
  }
  return url.toString();
}

export const CLIENT_SCHEMA_SQL = `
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

CREATE TABLE IF NOT EXISTS stock_transfers (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_number  TEXT        NOT NULL,
  source_branch_id UUID        NOT NULL REFERENCES branches(id),
  target_branch_id UUID        NOT NULL REFERENCES branches(id),
  source_ajue_num  TEXT,
  target_ajue_num  TEXT,
  status           TEXT        NOT NULL DEFAULT 'TRANSITO',
  motivo           TEXT        DEFAULT 'Traslado de inventario entre sedes',
  created_by       TEXT        NOT NULL,
  accepted_by      TEXT,
  accepted_at      TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS stock_transfer_items (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  transfer_id    UUID        NOT NULL REFERENCES stock_transfers(id) ON DELETE CASCADE,
  co_art         TEXT        NOT NULL,
  art_des        TEXT,
  co_alma_source TEXT        NOT NULL DEFAULT '01',
  co_alma_target TEXT        NOT NULL DEFAULT '01',
  total_art      NUMERIC     NOT NULL DEFAULT 1,
  accepted_art   NUMERIC     NOT NULL DEFAULT 0,
  costo_unit     NUMERIC     NOT NULL DEFAULT 0,
  co_uni         VARCHAR(20) DEFAULT 'UND',
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS inventory_sessions (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id         TEXT        NOT NULL,
  branch_name       TEXT        NOT NULL DEFAULT '',
  co_alma           TEXT        NOT NULL,
  des_alma          TEXT        NOT NULL DEFAULT '',
  name              TEXT        NOT NULL,
  notes             TEXT        NOT NULL DEFAULT '',
  status            TEXT        NOT NULL DEFAULT 'ronda_1' CHECK (status IN ('abierta', 'ronda_1', 'ronda_2', 'ronda_3', 'cerrada')),
  snapshot_taken_at TIMESTAMPTZ,
  snapshot_count    INTEGER     NOT NULL DEFAULT 0,
  created_by        UUID,
  created_by_name   TEXT        NOT NULL DEFAULT '',
  closed_at         TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_sites (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id  UUID        NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
  code        TEXT        NOT NULL DEFAULT '',
  name        TEXT        NOT NULL,
  description TEXT        NOT NULL DEFAULT '',
  sort_order  INTEGER     NOT NULL DEFAULT 0,
  active      BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_inv_sites_session_name UNIQUE (session_id, name)
);

CREATE TABLE IF NOT EXISTS inventory_groups (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id      UUID        NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
  name            TEXT        NOT NULL,
  description     TEXT        NOT NULL DEFAULT '',
  is_round3_group BOOLEAN     NOT NULL DEFAULT FALSE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_inv_groups_session_name UNIQUE (session_id, name)
);

CREATE TABLE IF NOT EXISTS inventory_group_members (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id UUID        NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
  group_id   UUID        NOT NULL REFERENCES inventory_groups(id) ON DELETE CASCADE,
  user_id    UUID        NOT NULL,
  user_name  TEXT        NOT NULL DEFAULT '',
  user_email TEXT        NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_inv_group_member UNIQUE (group_id, user_id)
);

CREATE TABLE IF NOT EXISTS inventory_assignments (
  id                UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id        UUID        NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
  round_number      SMALLINT    NOT NULL CHECK (round_number IN (1, 2, 3)),
  site_id           UUID        NOT NULL REFERENCES inventory_sites(id) ON DELETE CASCADE,
  group_id          UUID        NOT NULL REFERENCES inventory_groups(id) ON DELETE CASCADE,
  status            TEXT        NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'en_progreso', 'confirmado')),
  confirmed_at      TIMESTAMPTZ,
  confirmed_by      UUID,
  confirmed_by_name TEXT        NOT NULL DEFAULT '',
  created_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_inv_assignment_round_site UNIQUE (session_id, round_number, site_id)
);

CREATE TABLE IF NOT EXISTS inventory_count_entries (
  id                   UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id           UUID           NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
  assignment_id        UUID           NOT NULL REFERENCES inventory_assignments(id) ON DELETE CASCADE,
  round_number         SMALLINT       NOT NULL CHECK (round_number IN (1, 2, 3)),
  site_id              UUID           NOT NULL REFERENCES inventory_sites(id) ON DELETE CASCADE,
  group_id             UUID           NOT NULL REFERENCES inventory_groups(id) ON DELETE CASCADE,
  co_art               TEXT           NOT NULL,
  art_des              TEXT           NOT NULL DEFAULT '',
  modelo               TEXT           NOT NULL DEFAULT '',
  ref                  TEXT           NOT NULL DEFAULT '',
  co_uni               TEXT           NOT NULL DEFAULT 'UND',
  des_uni              TEXT           NOT NULL DEFAULT 'UND',
  campo7               TEXT           NOT NULL DEFAULT '',
  qty                  NUMERIC(18, 5) NOT NULL CHECK (qty >= 0),
  co_ubicacion_profit  TEXT           NOT NULL DEFAULT '',
  des_ubicacion_profit TEXT           NOT NULL DEFAULT '',
  user_id              UUID           NOT NULL,
  user_name            TEXT           NOT NULL DEFAULT '',
  status               TEXT           NOT NULL DEFAULT 'borrador' CHECK (status IN ('borrador', 'confirmado')),
  notes                TEXT           NOT NULL DEFAULT '',
  created_at           TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  updated_at           TIMESTAMPTZ    NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS inventory_system_snapshots (
  id            UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    UUID           NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
  co_art        TEXT           NOT NULL,
  art_des       TEXT           NOT NULL DEFAULT '',
  modelo        TEXT           NOT NULL DEFAULT '',
  ref           TEXT           NOT NULL DEFAULT '',
  co_uni        TEXT           NOT NULL DEFAULT 'UND',
  des_uni       TEXT           NOT NULL DEFAULT 'UND',
  co_lin        TEXT           NOT NULL DEFAULT '',
  lin_des       TEXT           NOT NULL DEFAULT '',
  co_cat        TEXT           NOT NULL DEFAULT '',
  cat_des       TEXT           NOT NULL DEFAULT '',
  campo7        TEXT           NOT NULL DEFAULT '',
  stock_act     NUMERIC(18, 5) NOT NULL DEFAULT 0,
  stock_des     NUMERIC(18, 5) NOT NULL DEFAULT 0,
  co_ubicacion  TEXT           NOT NULL DEFAULT '',
  co_ubicacion2 TEXT           NOT NULL DEFAULT '',
  co_ubicacion3 TEXT           NOT NULL DEFAULT '',
  created_at    TIMESTAMPTZ    NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_inv_snapshot_session_art UNIQUE (session_id, co_art)
);

CREATE TABLE IF NOT EXISTS inventory_round3_targets (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id    UUID        NOT NULL REFERENCES inventory_sessions(id) ON DELETE CASCADE,
  co_art        TEXT        NOT NULL,
  art_des       TEXT        NOT NULL DEFAULT '',
  modelo        TEXT        NOT NULL DEFAULT '',
  ref           TEXT        NOT NULL DEFAULT '',
  co_uni        TEXT        NOT NULL DEFAULT 'UND',
  des_uni       TEXT        NOT NULL DEFAULT 'UND',
  campo7        TEXT        NOT NULL DEFAULT '',
  site_id       UUID        NOT NULL REFERENCES inventory_sites(id) ON DELETE CASCADE,
  assignment_id UUID        REFERENCES inventory_assignments(id) ON DELETE SET NULL,
  status        TEXT        NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente', 'contado')),
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_inv_r3_target UNIQUE (session_id, co_art, site_id)
);

CREATE TABLE IF NOT EXISTS hka_emitted_invoices (
  id                    TEXT        PRIMARY KEY,
  profit_doc_num        TEXT,
  id_servicio           BIGINT,
  periodo               TEXT        NOT NULL DEFAULT '',
  cliente_nombre        TEXT        NOT NULL DEFAULT '',
  cliente_cedula        TEXT        NOT NULL DEFAULT '',
  tipo_identificacion   TEXT,
  numero_identificacion TEXT,
  tipo_documento        TEXT        NOT NULL DEFAULT '01',
  serie                 TEXT        NOT NULL DEFAULT '',
  numero_documento      TEXT        NOT NULL DEFAULT '',
  numero_control        TEXT        NOT NULL DEFAULT '',
  rango_asignado        TEXT,
  url_consulta          TEXT,
  imprenta_digital      TEXT,
  monto_usd             NUMERIC,
  monto_ves             NUMERIC     NOT NULL DEFAULT 0,
  base_imponible_ves    NUMERIC     NOT NULL DEFAULT 0,
  iva_ves               NUMERIC     NOT NULL DEFAULT 0,
  tasa_bcv              NUMERIC,
  tasa_bcv_fecha        TEXT,
  hka_codigo            TEXT        NOT NULL DEFAULT '',
  hka_mensaje           TEXT        NOT NULL DEFAULT '',
  hka_fecha_asignacion  TEXT,
  hka_hora_asignacion   TEXT,
  created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_by            TEXT,
  raw_resultado         JSONB
);

CREATE INDEX IF NOT EXISTS idx_profiles_email                 ON profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_active                ON profiles(active);
CREATE INDEX IF NOT EXISTS idx_roles_name                     ON roles(name);
CREATE INDEX IF NOT EXISTS idx_user_roles_user                ON user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_role                ON user_roles(role_id);
CREATE INDEX IF NOT EXISTS idx_branches_active                ON branches(active);
CREATE INDEX IF NOT EXISTS idx_printers_branch                ON printers(branch_id);
CREATE INDEX IF NOT EXISTS idx_audit_created                  ON audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_module_date              ON audit_log(module, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_transfers_source         ON stock_transfers(source_branch_id);
CREATE INDEX IF NOT EXISTS idx_stock_transfers_target         ON stock_transfers(target_branch_id);
CREATE INDEX IF NOT EXISTS idx_stock_transfers_created        ON stock_transfers(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_transfer_items_transfer  ON stock_transfer_items(transfer_id);
CREATE INDEX IF NOT EXISTS idx_inv_sessions_branch_status     ON inventory_sessions(branch_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_inv_sites_session_order        ON inventory_sites(session_id, sort_order, name);
CREATE INDEX IF NOT EXISTS idx_inv_groups_session             ON inventory_groups(session_id, name);
CREATE INDEX IF NOT EXISTS idx_inv_group_members_user         ON inventory_group_members(session_id, user_id);
CREATE INDEX IF NOT EXISTS idx_inv_assignments_group          ON inventory_assignments(session_id, group_id, round_number);
CREATE INDEX IF NOT EXISTS idx_inv_entries_session_art        ON inventory_count_entries(session_id, co_art);
CREATE INDEX IF NOT EXISTS idx_inv_entries_session_round_site ON inventory_count_entries(session_id, round_number, site_id);
CREATE INDEX IF NOT EXISTS idx_inv_entries_assignment_user    ON inventory_count_entries(assignment_id, user_id);
CREATE INDEX IF NOT EXISTS idx_inv_snapshot_session_art       ON inventory_system_snapshots(session_id, co_art);
CREATE INDEX IF NOT EXISTS idx_inv_r3_session_site            ON inventory_round3_targets(session_id, site_id, status);
CREATE INDEX IF NOT EXISTS idx_hka_emitted_periodo            ON hka_emitted_invoices(periodo, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_hka_emitted_profit_doc         ON hka_emitted_invoices(profit_doc_num);
CREATE INDEX IF NOT EXISTS idx_hka_emitted_control            ON hka_emitted_invoices(numero_control);
CREATE INDEX IF NOT EXISTS idx_hka_emitted_serie_doc          ON hka_emitted_invoices(serie, numero_documento);

CREATE OR REPLACE FUNCTION update_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated ON profiles;
CREATE TRIGGER trg_profiles_updated
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS trg_roles_updated ON roles;
CREATE TRIGGER trg_roles_updated
  BEFORE UPDATE ON roles
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS trg_branches_updated ON branches;
CREATE TRIGGER trg_branches_updated
  BEFORE UPDATE ON branches
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS trg_stock_transfers_updated ON stock_transfers;
CREATE TRIGGER trg_stock_transfers_updated
  BEFORE UPDATE ON stock_transfers
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS trg_inv_sessions_updated ON inventory_sessions;
CREATE TRIGGER trg_inv_sessions_updated
  BEFORE UPDATE ON inventory_sessions
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS trg_inv_assignments_updated ON inventory_assignments;
CREATE TRIGGER trg_inv_assignments_updated
  BEFORE UPDATE ON inventory_assignments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

DROP TRIGGER IF EXISTS trg_inv_entries_updated ON inventory_count_entries;
CREATE TRIGGER trg_inv_entries_updated
  BEFORE UPDATE ON inventory_count_entries
  FOR EACH ROW EXECUTE FUNCTION update_updated_at();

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

const DEFAULT_ADMIN_PERMISSIONS = {
  dashboard: { read: true, create: true, update: true, delete: true, void: false, others: false },
  sales_customers: { read: true, create: true, update: true, delete: true, void: false, others: true },
  sales_quotes: { read: true, create: true, update: true, delete: true, void: true, others: true, authorize: true },
  sales_orders: { read: true, create: true, update: true, delete: true, void: true, others: true, authorize: true },
  sales_price_checker: { read: true, create: false, update: false, delete: false, void: false, others: false },
  cash_billing: { read: true, create: true, update: false, delete: true, void: true, others: true },
  cash_payments: { read: true, create: true, update: true, delete: true, void: true, others: true, authorize: true },
  cash_advances: { read: true, create: true, update: false, delete: true, void: true, others: true },
  cash_credits: { read: true, create: true, update: true, delete: true, void: true, others: true },
  cash_exchange: { read: true, create: true, update: true, delete: true, void: false, others: true },
  sec_articles: { read: true, create: true, update: true, delete: true, void: false, others: true },
  sec_article_images: { read: true, create: true, update: true, delete: true, void: false, others: false },
  sec_users: { read: true, create: true, update: true, delete: true, void: false, others: true },
  sec_roles: { read: true, create: true, update: true, delete: true, void: false, others: true },
  sec_branches: { read: true, create: true, update: true, delete: true, void: false, others: true },
  sec_printers: { read: true, create: true, update: true, delete: true, void: true, others: true },
  sec_settings: { read: true, create: true, update: true, delete: true, void: false, others: true },
  sec_integrations: { read: true, create: true, update: true, delete: true, void: false, others: true },
  sec_audit: { read: true, create: true, update: true, delete: true, void: false, others: true },
  saas_subscription: { read: true, create: true, update: true, delete: false, void: false, others: false },
  inv_receipts: { read: true, create: true, update: true, delete: true, void: true, others: true },
  inv_dispatches: { read: true, create: true, update: true, delete: true, void: true, others: true },
  inv_transfers: { read: true, create: true, update: true, delete: true, void: false, others: true },
  inv_warehouse_transfers: { read: true, create: true, update: true, delete: true, void: true, others: true, authorize: true },
  inv_adjustments: { read: true, create: true, update: true, delete: true, void: true, others: true },
  pur_suppliers: { read: true, create: true, update: true, delete: true, void: false, others: false },
  pur_categories: { read: true, create: true, update: true, delete: true, void: false, others: true },
  pur_lines: { read: true, create: true, update: true, delete: true, void: false, others: true },
  pur_sublines: { read: true, create: true, update: true, delete: true, void: false, others: true },
  pur_articles: { read: true, create: true, update: true, delete: true, void: false, others: true },
  pur_margins: { read: true, create: true, update: true, delete: true, void: false, others: true },
  pur_orders: { read: true, create: true, update: true, delete: true, void: true, others: true },
  pur_invoices: { read: true, create: true, update: false, delete: true, void: true, others: true },
  pur_documents: { read: true, create: true, update: false, delete: true, void: true, others: true },
  pur_payments: { read: true, create: true, update: true, delete: true, void: true, others: true, authorize: true },
  bank_movements: { read: true, create: true, update: true, delete: true, void: true, others: true },
  bank_reconciliation: { read: true, create: true, update: true, delete: true, void: false, others: true },
  bank_income_expense: { read: true, create: true, update: true, delete: true, void: false, others: false },
  reports_receivables: { read: true, create: false, update: false, delete: false, void: false, others: true },
  reports_payables: { read: true, create: false, update: false, delete: false, void: false, others: true },
  reports_collections_summary: { read: true, create: false, update: false, delete: false, void: false, others: false },
  reports_cashier_month: { read: true, create: false, update: false, delete: false, void: false, others: false },
  reports_sales_analysis: { read: true, create: false, update: false, delete: false, void: false, others: false },
  reports_vendor_performance: { read: true, create: false, update: false, delete: false, void: false, others: false },
  reports_article_sales: { read: true, create: false, update: false, delete: false, void: false, others: false },
  reports_article_stock: { read: true, create: false, update: false, delete: false, void: false, others: false },
  reports_article_prices: { read: true, create: false, update: false, delete: false, void: false, others: false },
  reports_exchange_diff: { read: true, create: false, update: false, delete: false, void: false, others: false },
  reports_detailed_account: { read: true, create: false, update: false, delete: false, void: false, others: true },
  rep_analisis_compras: { read: true, create: false, update: false, delete: false, void: false, others: false },
};

async function databaseExists(dbName: string): Promise<boolean> {
  const safeDb = sanitizeDbName(dbName);
  const res = await querySaasDb(`SELECT 1 FROM pg_database WHERE datname = $1 LIMIT 1`, [safeDb]);
  return (res.rowCount ?? 0) > 0;
}

export async function inspectClientDatabase(
  dbName: string,
  hostOverride?: string | null,
  portOverride?: number | null
): Promise<ClientDbInspection> {
  const safeDb = sanitizeDbName(dbName);
  const baseResult: ClientDbInspection = {
    dbName: safeDb,
    exists: false,
    reachable: false,
    error: null,
    branchesCount: 0,
    usersCount: 0,
    rolesCount: 0,
    printersCount: 0,
    integrationsCount: 0,
    systemSettings: null,
    branches: [],
  };

  try {
    const exists = await databaseExists(safeDb);
    if (!exists) {
      return baseResult;
    }
    baseResult.exists = true;
  } catch (err: any) {
    return { ...baseResult, error: err?.message || 'Error consultando pg_database' };
  }

  const clientPool = new Pool({
    connectionString: buildClientDbUrl(safeDb, hostOverride, portOverride),
    max: 2,
    connectionTimeoutMillis: 3000,
  });

  try {
    const [bCount, uCount, rCount, pCount, iCount, sRes, bRes] = await Promise.all([
      clientPool.query(`SELECT COUNT(*)::int AS total FROM branches`).catch(() => ({ rows: [{ total: 0 }] })),
      clientPool.query(`SELECT COUNT(*)::int AS total FROM profiles`).catch(() => ({ rows: [{ total: 0 }] })),
      clientPool.query(`SELECT COUNT(*)::int AS total FROM roles`).catch(() => ({ rows: [{ total: 0 }] })),
      clientPool.query(`SELECT COUNT(*)::int AS total FROM printers`).catch(() => ({ rows: [{ total: 0 }] })),
      clientPool.query(`SELECT COUNT(*)::int AS total FROM api_integrations`).catch(() => ({ rows: [{ total: 0 }] })),
      clientPool
        .query(`SELECT app_name, app_title, primary_color, app_logo_url FROM system_settings ORDER BY id ASC LIMIT 1`)
        .catch(() => ({ rows: [] })),
      clientPool
        .query(`SELECT id::text, name, agent_url, profit_server_id, active FROM branches ORDER BY sort_order ASC, name ASC LIMIT 25`)
        .catch(() => ({ rows: [] })),
    ]);

    const settingsRow = sRes.rows[0];
    return {
      dbName: safeDb,
      exists: true,
      reachable: true,
      error: null,
      branchesCount: Number(bCount.rows[0]?.total ?? 0),
      usersCount: Number(uCount.rows[0]?.total ?? 0),
      rolesCount: Number(rCount.rows[0]?.total ?? 0),
      printersCount: Number(pCount.rows[0]?.total ?? 0),
      integrationsCount: Number(iCount.rows[0]?.total ?? 0),
      systemSettings: settingsRow
        ? {
            app_name: String(settingsRow.app_name || 'Sync2K'),
            app_title: String(settingsRow.app_title || ''),
            primary_color: String(settingsRow.primary_color || '#3b82f6'),
            logo_url: String(settingsRow.app_logo_url || '/logo.png'),
          }
        : null,
      branches: (bRes.rows || []).map((b: any) => ({
        id: String(b.id),
        name: String(b.name),
        agent_url: b.agent_url ?? null,
        profit_server_id: b.profit_server_id ?? null,
        active: Boolean(b.active),
      })),
    };
  } catch (err: any) {
    return {
      ...baseResult,
      exists: true,
      reachable: false,
      error: err?.message || 'No se pudo conectar a la base de datos del cliente.',
    };
  } finally {
    await clientPool.end().catch(() => {});
  }
}

export async function upsertClientAdminUser(
  dbName: string,
  adminSeed: {
    email: string;
    password: string;
    fullName?: string | null;
    profitUser?: string | null;
  },
  hostOverride?: string | null,
  portOverride?: number | null
): Promise<void> {
  const safeDb = sanitizeDbName(dbName);
  const email = adminSeed.email.trim().toLowerCase();
  if (!email || !adminSeed.password) {
    throw new Error('Correo y contraseña del administrador son obligatorios.');
  }

  const passwordHash = await bcrypt.hash(adminSeed.password, 10);
  const fullName = adminSeed.fullName?.trim() || 'Administrador';
  const profitUser = adminSeed.profitUser?.trim() || 'PROFIT';

  const clientPool = new Pool({
    connectionString: buildClientDbUrl(safeDb, hostOverride, portOverride),
    max: 2,
    connectionTimeoutMillis: 5000,
  });

  const client = await clientPool.connect();
  try {
    await client.query('BEGIN');

    // Asegurar rol Administrador
    let roleRes = await client.query(`SELECT id FROM roles WHERE LOWER(name) = 'administrador' LIMIT 1`);
    let roleId: string;
    if ((roleRes.rowCount ?? 0) > 0) {
      roleId = String(roleRes.rows[0].id);
    } else {
      const insertedRole = await client.query(
        `INSERT INTO roles (name, permissions, branch_ids, warehouse_ids)
         VALUES ('Administrador', $1::jsonb, ARRAY[]::uuid[], ARRAY[]::text[])
         RETURNING id`,
        [JSON.stringify(DEFAULT_ADMIN_PERMISSIONS)]
      );
      roleId = String(insertedRole.rows[0].id);
    }

    const existingUser = await client.query(
      `SELECT id FROM profiles WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [email]
    );

    let userId: string;
    if ((existingUser.rowCount ?? 0) > 0) {
      userId = String(existingUser.rows[0].id);
      await client.query(
        `UPDATE profiles
         SET
           full_name = COALESCE($2, full_name),
           password_hash = $3,
           profit_user = COALESCE($4, profit_user),
           active = true,
           updated_at = now()
         WHERE id = $1`,
        [userId, fullName, passwordHash, profitUser]
      );
    } else {
      const insertedUser = await client.query(
        `INSERT INTO profiles (full_name, email, password_hash, profit_user, active)
         VALUES ($1, $2, $3, $4, true)
         RETURNING id`,
        [fullName, email, passwordHash, profitUser]
      );
      userId = String(insertedUser.rows[0].id);
    }

    await client.query(
      `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2) ON CONFLICT (user_id, role_id) DO NOTHING`,
      [userId, roleId]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
    await clientPool.end().catch(() => {});
  }
}

export async function provisionClientDatabase(
  company: {
    id: string;
    code: string;
    name: string;
    business_name?: string | null;
    rif?: string | null;
    logo_url?: string | null;
    primary_color?: string | null;
    app_title?: string | null;
    footer_text?: string | null;
    db_name?: string | null;
    db_host?: string | null;
    db_port?: number | null;
    agent_url?: string | null;
    agent_token?: string | null;
  },
  adminSeed?: {
    email: string;
    password: string;
    fullName?: string | null;
    profitUser?: string | null;
  } | null
): Promise<{ dbName: string }> {
  const safeDb = sanitizeDbName(company.db_name || company.code);

  // 1. CREATE DATABASE fuera de transacción si aún no existe
  const masterPool = getSaasPool();
  const exists = await databaseExists(safeDb);
  if (!exists) {
    await masterPool.query(`CREATE DATABASE "${safeDb}"`);
  }

  // 2. Aplicar DDL del cliente y seeds base
  const clientPool = new Pool({
    connectionString: buildClientDbUrl(safeDb, company.db_host, company.db_port),
    max: 2,
    connectionTimeoutMillis: 10000,
  });

  const client = await clientPool.connect();
  try {
    await client.query('BEGIN');
    await client.query(CLIENT_SCHEMA_SQL);

    // Seed system_settings si está vacía
    const settingsCheck = await client.query(`SELECT COUNT(*)::int AS total FROM system_settings`);
    if (Number(settingsCheck.rows[0]?.total ?? 0) === 0) {
      await client.query(
        `INSERT INTO system_settings (id, app_name, app_title, app_logo_url, app_logo_width, primary_color, footer_text, pwa_enabled)
         VALUES (1, $1, $2, $3, 200, $4, $5, true)
         ON CONFLICT (id) DO NOTHING`,
        [
          company.name,
          company.app_title || `${company.name} | Sync2K`,
          company.logo_url || '/logo.png',
          company.primary_color || '#3b82f6',
          company.footer_text || `© ${new Date().getFullYear()} ${company.name}. Todos los Derechos Reservados.`,
        ]
      );
    }

    // Seed correlativos globales
    await client.query(
      `INSERT INTO global_consecutivos (tipo, prox_n, updated_at)
       VALUES ('C016', 1, NOW()), ('C015', 1, NOW())
       ON CONFLICT (tipo) DO NOTHING`
    );

    // Seed rol Administrador si aún no existe ningún rol
    const roleCheck = await client.query(`SELECT COUNT(*)::int AS total FROM roles`);
    if (Number(roleCheck.rows[0]?.total ?? 0) === 0) {
      await client.query(
        `INSERT INTO roles (name, permissions, branch_ids, warehouse_ids)
         VALUES ('Administrador', $1::jsonb, ARRAY[]::uuid[], ARRAY[]::text[])`,
        [JSON.stringify(DEFAULT_ADMIN_PERMISSIONS)]
      );
    }

    // Seed sede inicial si aún no existe ninguna sucursal y hay agent_url configurado
    const branchCheck = await client.query(`SELECT COUNT(*)::int AS total FROM branches`);
    if (Number(branchCheck.rows[0]?.total ?? 0) === 0 && company.agent_url?.trim()) {
      await client.query(
        `INSERT INTO branches (
           name, business_name, rif, agent_url, agent_token,
           profit_branch_codes, profit_server_id, default_warehouse, active
         )
         VALUES ($1, $2, $3, $4, COALESCE(NULLIF($5, ''), gen_random_uuid()::text), '[{"code": "001", "is_default": true}]'::jsonb, 'G1', '01', true)`,
        [
          'Sede Principal',
          company.business_name || company.name,
          company.rif || null,
          company.agent_url.trim(),
          company.agent_token?.trim() || '',
        ]
      );
    }

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
    await clientPool.end().catch(() => {});
  }

  // 3. Crear usuario administrador inicial si fue provisto
  if (adminSeed?.email?.trim() && adminSeed?.password) {
    await upsertClientAdminUser(safeDb, adminSeed, company.db_host, company.db_port);
  }

  // 4. Registrar estado en BD maestra
  await querySaasDb(
    `UPDATE companies
     SET db_name = $2, db_provisioned = true, db_provisioned_at = now(), updated_at = now()
     WHERE id = $1`,
    [company.id, safeDb]
  );
  clearTenantResolverCache();

  return { dbName: safeDb };
}

export async function syncAllClientDatabasesSchema(): Promise<{
  total: number;
  synced: number;
  failed: Array<{ code: string; name: string; error: string }>;
}> {
  const res = await querySaasDb(`
    SELECT
      id::text AS id,
      code,
      name,
      business_name,
      rif,
      logo_url,
      primary_color,
      app_title,
      footer_text,
      db_name,
      db_host,
      db_port,
      agent_url,
      agent_token
    FROM companies
    WHERE db_name IS NOT NULL AND TRIM(db_name) <> ''
    ORDER BY code ASC
  `);

  let synced = 0;
  const failed: Array<{ code: string; name: string; error: string }> = [];

  for (const row of res.rows) {
    try {
      await provisionClientDatabase({
        id: String(row.id),
        code: String(row.code),
        name: String(row.name),
        business_name: row.business_name ?? null,
        rif: row.rif ?? null,
        logo_url: row.logo_url ?? null,
        primary_color: row.primary_color ?? null,
        app_title: row.app_title ?? null,
        footer_text: row.footer_text ?? null,
        db_name: row.db_name ?? null,
        db_host: row.db_host ?? null,
        db_port: row.db_port ? Number(row.db_port) : null,
        agent_url: row.agent_url ?? null,
        agent_token: row.agent_token ?? null,
      });
      synced++;
    } catch (err: any) {
      failed.push({
        code: String(row.code),
        name: String(row.name),
        error: err?.message || 'Error desconocido al sincronizar esquema',
      });
    }
  }

  return {
    total: res.rows.length,
    synced,
    failed,
  };
}

export async function dropClientDatabase(
  dbName: string
): Promise<{ dbName: string; dropped: boolean }> {
  const safeDb = sanitizeDbName(dbName);
  const protectedDbs = new Set(['postgres', 'template0', 'template1', 'sync2k_local']);

  for (const rawUrl of [
    env.SAAS_PG_URL,
    env.LOCAL_PG_URL,
    process.env.SAAS_PG_URL,
    process.env.LOCAL_PG_URL,
  ]) {
    if (!rawUrl) continue;
    try {
      const parsed = new URL(rawUrl);
      const pathDb = parsed.pathname.replace(/^\/+/, '').trim().toLowerCase();
      if (pathDb) protectedDbs.add(pathDb);
    } catch {
      // ignore invalid url
    }
  }

  const activeDb = getActiveTenant()?.dbName?.trim().toLowerCase();
  if (activeDb) protectedDbs.add(activeDb);

  if (protectedDbs.has(safeDb)) {
    throw new Error(`Operación bloqueada: no se puede eliminar la base de datos protegida "${safeDb}".`);
  }

  const exists = await databaseExists(safeDb);
  if (!exists) {
    return { dbName: safeDb, dropped: false };
  }

  await closeTenantPoolByDbName(safeDb);

  const masterPool = getSaasPool();
  await masterPool.query(
    `SELECT pg_terminate_backend(pid)
     FROM pg_stat_activity
     WHERE datname = $1 AND pid <> pg_backend_pid()`,
    [safeDb]
  );

  await masterPool.query(`DROP DATABASE IF EXISTS "${safeDb}"`);
  return { dbName: safeDb, dropped: true };
}
