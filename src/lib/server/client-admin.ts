import crypto from 'node:crypto';
import pg from 'pg';
import bcrypt from 'bcryptjs';
import { clearTenantResolverCache, querySaasDb } from '$lib/server/local-db';
import { buildClientDbUrl } from '$lib/server/provisioning';

const { Pool } = pg;

export interface ProfitBranchCode {
  code: string;
  is_default: boolean;
}

export interface ClientBranch {
  id: string;
  name: string;
  business_name: string | null;
  rif: string | null;
  address: string | null;
  phone: string | null;
  logo_url: string | null;
  agent_url: string | null;
  agent_token: string;
  profit_branch_codes: ProfitBranchCode[];
  profit_server_id: string | null;
  local_dns_alias: string | null;
  default_warehouse: string | null;
  default_seller: string | null;
  allow_decimals_units: string[];
  sql_config: Record<string, any>;
  active: boolean;
  sort_order: number;
  updated_at: string;
}

export interface ClientSystemSettings {
  id: number;
  app_name: string;
  app_title: string;
  app_logo_url: string;
  app_logo_width: number;
  primary_color: string;
  footer_text: string;
  pwa_enabled: boolean;
  updated_at: string;
}

export interface ClientUserRow {
  id: string;
  full_name: string;
  email: string;
  profit_user: string | null;
  active: boolean;
  has_password: boolean;
  roles: string[];
  role_ids: string[];
}

export interface ClientRole {
  id: string;
  name: string;
  permissions: Record<string, Record<string, boolean>>;
  branch_ids: string[];
  warehouse_ids: string[];
  users_count: number;
  created_at: string;
  updated_at: string;
}

async function withClientPool<T>(
  dbName: string,
  host: string | null | undefined,
  port: number | null | undefined,
  fn: (pool: pg.Pool) => Promise<T>
): Promise<T> {
  const pool = new Pool({
    connectionString: buildClientDbUrl(dbName, host, port),
    max: 2,
    connectionTimeoutMillis: 6000,
  });

  try {
    return await fn(pool);
  } finally {
    await pool.end().catch(() => {});
  }
}

export function normalizeProfitBranchCodes(raw: unknown): ProfitBranchCode[] {
  if (!raw) return [{ code: '01', is_default: true }];

  if (Array.isArray(raw)) {
    const mapped = raw
      .map((item: any, idx: number) => {
        if (typeof item === 'object' && item !== null) {
          const code = String(item.code || item.co_sucu || '').trim();
          if (!code) return null;
          return { code, is_default: Boolean(item.is_default ?? item.isDefault ?? idx === 0) };
        }
        const code = String(item || '').trim();
        return code ? { code, is_default: idx === 0 } : null;
      })
      .filter((x): x is ProfitBranchCode => x !== null);
    if (mapped.length > 0 && !mapped.some((x) => x.is_default)) {
      mapped[0].is_default = true;
    }
    return mapped.length > 0 ? mapped : [{ code: '01', is_default: true }];
  }

  const str = String(raw).trim();
  if (!str) return [{ code: '01', is_default: true }];
  if (str.startsWith('[')) {
    try {
      return normalizeProfitBranchCodes(JSON.parse(str));
    } catch {}
  }

  const codes = str
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (codes.length === 0) return [{ code: '01', is_default: true }];
  return codes.map((code, idx) => ({ code, is_default: idx === 0 }));
}

export function normalizeAllowDecimalsUnits(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((u) => String(u).replace(/[\[\]"']/g, '').trim().toUpperCase()).filter(Boolean);
  }
  const str = String(raw).trim();
  if (!str) return [];
  if (str.startsWith('[')) {
    try {
      const parsed = JSON.parse(str);
      if (Array.isArray(parsed)) return normalizeAllowDecimalsUnits(parsed);
    } catch {}
  }
  return str
    .replace(/[\[\]"'{}]/g, '')
    .split(',')
    .map((u) => u.trim().toUpperCase())
    .filter(Boolean);
}

function mapBranchRow(row: any): ClientBranch {
  return {
    id: String(row.id),
    name: String(row.name),
    business_name: row.business_name ?? null,
    rif: row.rif ?? null,
    address: row.address ?? null,
    phone: row.phone ?? null,
    logo_url: row.logo_url ?? null,
    agent_url: row.agent_url ?? null,
    agent_token: String(row.agent_token || ''),
    profit_branch_codes: normalizeProfitBranchCodes(row.profit_branch_codes),
    profit_server_id: row.profit_server_id ?? null,
    local_dns_alias: row.local_dns_alias ?? null,
    default_warehouse: row.default_warehouse ?? null,
    default_seller: row.default_seller ?? '01',
    allow_decimals_units: normalizeAllowDecimalsUnits(row.allow_decimals_units),
    sql_config: typeof row.sql_config === 'object' && row.sql_config ? row.sql_config : {},
    active: Boolean(row.active),
    sort_order: Number(row.sort_order ?? 0),
    updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
  };
}

async function syncPrimaryAgentToMasterCompany(
  companyId: string,
  pool: pg.Pool
): Promise<void> {
  const res = await pool.query(
    `SELECT agent_url, agent_token
     FROM branches
     WHERE active = true
     ORDER BY sort_order ASC, name ASC
     LIMIT 1`
  );
  const first = res.rows[0];
  await querySaasDb(
    `UPDATE companies
     SET agent_url = $2, agent_token = $3, updated_at = now()
     WHERE id = $1`,
    [companyId, first?.agent_url ?? null, first?.agent_token ?? null]
  );
  clearTenantResolverCache();
}

export async function listClientBranches(
  dbName: string,
  host?: string | null,
  port?: number | null
): Promise<ClientBranch[]> {
  return withClientPool(dbName, host, port, async (pool) => {
    const res = await pool.query(`SELECT * FROM branches ORDER BY sort_order ASC, name ASC`);
    return res.rows.map(mapBranchRow);
  });
}

export async function getClientBranchById(
  dbName: string,
  branchId: string,
  host?: string | null,
  port?: number | null
): Promise<ClientBranch | null> {
  return withClientPool(dbName, host, port, async (pool) => {
    const res = await pool.query(`SELECT * FROM branches WHERE id = $1 LIMIT 1`, [branchId]);
    if ((res.rowCount ?? 0) === 0) return null;
    return mapBranchRow(res.rows[0]);
  });
}

export interface SaveClientBranchInput {
  id?: string | null;
  name: string;
  business_name?: string | null;
  rif?: string | null;
  address?: string | null;
  phone?: string | null;
  logo_url?: string | null;
  agent_url?: string | null;
  agent_token?: string | null;
  profit_branch_codes: string | ProfitBranchCode[];
  profit_server_id?: string | null;
  local_dns_alias?: string | null;
  default_warehouse?: string | null;
  default_seller?: string | null;
  allow_decimals_units?: string | string[];
  sql_server?: string | null;
  sql_database?: string | null;
  sql_port?: number | null;
  sql_user?: string | null;
  sql_password?: string | null;
  active?: boolean;
  sort_order?: number;
}

export async function saveClientBranch(
  dbName: string,
  companyId: string,
  input: SaveClientBranchInput,
  host?: string | null,
  port?: number | null
): Promise<ClientBranch> {
  return withClientPool(dbName, host, port, async (pool) => {
    let prevSqlConfig: Record<string, any> = {};
    let prevToken = '';
    let prevLogo: string | null = null;

    if (input.id) {
      const existing = await pool.query(
        `SELECT sql_config, agent_token, logo_url FROM branches WHERE id = $1 LIMIT 1`,
        [input.id]
      );
      if ((existing.rowCount ?? 0) === 0) {
        throw new Error('Sucursal no encontrada en la base de datos del cliente.');
      }
      prevSqlConfig =
        typeof existing.rows[0].sql_config === 'object' && existing.rows[0].sql_config
          ? existing.rows[0].sql_config
          : {};
      prevToken = String(existing.rows[0].agent_token || '');
      prevLogo = existing.rows[0].logo_url ?? null;
    }

    const mergedSqlConfig: Record<string, any> = { ...prevSqlConfig };
    if (input.sql_server !== undefined) {
      const cleanHost = input.sql_server?.trim() || '';
      mergedSqlConfig.host = cleanHost;
      mergedSqlConfig.server = cleanHost;
    }
    if (input.sql_database !== undefined) mergedSqlConfig.database = input.sql_database?.trim() || '';
    if (input.sql_port !== undefined) mergedSqlConfig.port = Number(input.sql_port || 1433);
    if (input.sql_user !== undefined) mergedSqlConfig.user = input.sql_user?.trim() || '';
    if (input.sql_password && input.sql_password.trim()) {
      mergedSqlConfig.password = input.sql_password.trim();
    }

    const codes = normalizeProfitBranchCodes(input.profit_branch_codes);
    const decimals = normalizeAllowDecimalsUnits(input.allow_decimals_units);
    const finalToken =
      input.agent_token?.trim() ||
      prevToken ||
      crypto.randomBytes(24).toString('hex');
    const finalLogo = input.logo_url?.trim() || prevLogo || null;

    let savedRow: any;
    if (input.id) {
      const res = await pool.query(
        `UPDATE branches
         SET
           name = $2,
           business_name = $3,
           rif = $4,
           address = $5,
           phone = $6,
           logo_url = $7,
           agent_url = $8,
           agent_token = $9,
           profit_branch_codes = $10::jsonb,
           profit_server_id = $11,
           local_dns_alias = $12,
           default_warehouse = $13,
           default_seller = $14,
           allow_decimals_units = $15::text[],
           sql_config = $16::jsonb,
           active = $17,
           sort_order = $18,
           updated_at = now()
         WHERE id = $1
         RETURNING *`,
        [
          input.id,
          input.name.trim(),
          input.business_name?.trim() || null,
          input.rif?.trim() || null,
          input.address?.trim() || null,
          input.phone?.trim() || null,
          finalLogo,
          input.agent_url?.trim() || null,
          finalToken,
          JSON.stringify(codes),
          input.profit_server_id?.trim() || null,
          input.local_dns_alias?.trim() || null,
          input.default_warehouse?.trim() || '01',
          input.default_seller?.trim() || '01',
          decimals,
          JSON.stringify(mergedSqlConfig),
          input.active ?? true,
          Math.trunc(Number(input.sort_order ?? 0)),
        ]
      );
      savedRow = res.rows[0];
    } else {
      const res = await pool.query(
        `INSERT INTO branches (
           name, business_name, rif, address, phone, logo_url,
           agent_url, agent_token, profit_branch_codes, profit_server_id, local_dns_alias,
           default_warehouse, default_seller, allow_decimals_units, sql_config, active, sort_order
         )
         VALUES (
           $1, $2, $3, $4, $5, $6,
           $7, $8, $9::jsonb, $10, $11,
           $12, $13, $14::text[], $15::jsonb, $16, $17
         )
         RETURNING *`,
        [
          input.name.trim(),
          input.business_name?.trim() || null,
          input.rif?.trim() || null,
          input.address?.trim() || null,
          input.phone?.trim() || null,
          finalLogo,
          input.agent_url?.trim() || null,
          finalToken,
          JSON.stringify(codes),
          input.profit_server_id?.trim() || null,
          input.local_dns_alias?.trim() || null,
          input.default_warehouse?.trim() || '01',
          input.default_seller?.trim() || '01',
          decimals,
          JSON.stringify(mergedSqlConfig),
          input.active ?? true,
          Math.trunc(Number(input.sort_order ?? 0)),
        ]
      );
      savedRow = res.rows[0];
    }

    await syncPrimaryAgentToMasterCompany(companyId, pool);
    return mapBranchRow(savedRow);
  });
}

export async function deleteClientBranch(
  dbName: string,
  companyId: string,
  branchId: string,
  host?: string | null,
  port?: number | null
): Promise<void> {
  await withClientPool(dbName, host, port, async (pool) => {
    await pool.query(`DELETE FROM branches WHERE id = $1`, [branchId]);
    await syncPrimaryAgentToMasterCompany(companyId, pool);
  });
}

export async function testBranchAgentConnection(branch: {
  id: string;
  agent_url: string | null;
  agent_token: string;
  profit_server_id?: string | null;
}): Promise<{ ok: boolean; status: number; message: string; latencyMs: number }> {
  if (!branch.agent_url?.trim()) {
    return {
      ok: false,
      status: 0,
      message: 'La sucursal no tiene URL de agente configurada.',
      latencyMs: 0,
    };
  }

  const rawUrl = branch.agent_url.trim().replace(/\/+$/, '');
  const baseUrl = rawUrl.endsWith('/api/v1') ? rawUrl : `${rawUrl}/api/v1`;
  const serverKey = encodeURIComponent(branch.profit_server_id?.trim() || branch.id);
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-api-key': branch.agent_token || '',
    'x-branch-id': branch.id,
  };

  const candidates = [
    `${baseUrl}/config/test-connection/${serverKey}`,
    `${baseUrl}/health`,
    `${rawUrl}/health`,
  ];

  const start = Date.now();
  let lastError = 'Sin respuesta del agente';

  for (const url of candidates) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        headers,
        signal: AbortSignal.timeout(8000),
      });
      const latencyMs = Date.now() - start;

      if (res.status === 404) {
        lastError = `404 en ${url}`;
        continue;
      }

      const json = await res.json().catch(() => null);
      if (res.ok && json?.success !== false) {
        return {
          ok: true,
          status: res.status,
          message: String(json?.message || `Agente en línea (${res.status})`),
          latencyMs,
        };
      }

      return {
        ok: false,
        status: res.status,
        message: String(json?.message || `Error HTTP ${res.status} al conectar con el agente.`),
        latencyMs,
      };
    } catch (err: any) {
      lastError = err?.message || 'Error de red';
    }
  }

  return {
    ok: false,
    status: 0,
    message: `No se pudo contactar al agente (${lastError}).`,
    latencyMs: Date.now() - start,
  };
}

export async function getClientSystemSettings(
  dbName: string,
  host?: string | null,
  port?: number | null
): Promise<ClientSystemSettings> {
  return withClientPool(dbName, host, port, async (pool) => {
    const res = await pool.query(`SELECT * FROM system_settings ORDER BY id ASC LIMIT 1`);
    const row = res.rows[0];
    if (!row) {
      return {
        id: 1,
        app_name: 'Sync2K',
        app_title: 'Sync2K | Gestión Inteligente',
        app_logo_url: '/logo.png',
        app_logo_width: 200,
        primary_color: '#3b82f6',
        footer_text: '© 2026 Sync2K. Todos los Derechos Reservados.',
        pwa_enabled: true,
        updated_at: new Date().toISOString(),
      };
    }

    return {
      id: Number(row.id),
      app_name: String(row.app_name || 'Sync2K'),
      app_title: String(row.app_title || 'Sync2K | Gestión Inteligente'),
      app_logo_url: String(row.app_logo_url || '/logo.png'),
      app_logo_width: Number(row.app_logo_width ?? 200),
      primary_color: String(row.primary_color || '#3b82f6'),
      footer_text: String(row.footer_text || ''),
      pwa_enabled: Boolean(row.pwa_enabled),
      updated_at: row.updated_at ? new Date(row.updated_at).toISOString() : new Date().toISOString(),
    };
  });
}

export async function saveClientSystemSettings(
  dbName: string,
  companyId: string,
  input: {
    app_name: string;
    app_title: string;
    app_logo_url: string;
    app_logo_width: number;
    primary_color: string;
    footer_text: string;
    pwa_enabled: boolean;
  },
  host?: string | null,
  port?: number | null
): Promise<ClientSystemSettings> {
  return withClientPool(dbName, host, port, async (pool) => {
    const existing = await pool.query(`SELECT id FROM system_settings ORDER BY id ASC LIMIT 1`);
    const targetId = existing.rows[0]?.id ? Number(existing.rows[0].id) : 1;

    const res = await pool.query(
      `INSERT INTO system_settings (
         id, app_name, app_title, app_logo_url, app_logo_width,
         primary_color, footer_text, pwa_enabled, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, now())
       ON CONFLICT (id) DO UPDATE SET
         app_name = EXCLUDED.app_name,
         app_title = EXCLUDED.app_title,
         app_logo_url = EXCLUDED.app_logo_url,
         app_logo_width = EXCLUDED.app_logo_width,
         primary_color = EXCLUDED.primary_color,
         footer_text = EXCLUDED.footer_text,
         pwa_enabled = EXCLUDED.pwa_enabled,
         updated_at = now()
       RETURNING *`,
      [
        targetId,
        input.app_name.trim(),
        input.app_title.trim(),
        input.app_logo_url.trim() || '/logo.png',
        Math.max(60, Math.min(500, Math.trunc(input.app_logo_width || 200))),
        input.primary_color.trim() || '#3b82f6',
        input.footer_text.trim(),
        Boolean(input.pwa_enabled),
      ]
    );

    await querySaasDb(
      `UPDATE companies
       SET
         name = $2,
         app_title = $3,
         logo_url = $4,
         primary_color = $5,
         footer_text = $6,
         updated_at = now()
       WHERE id = $1`,
      [
        companyId,
        input.app_name.trim(),
        input.app_title.trim(),
        input.app_logo_url.trim() || null,
        input.primary_color.trim() || '#3b82f6',
        input.footer_text.trim() || null,
      ]
    );
    clearTenantResolverCache();

    const row = res.rows[0];
    return {
      id: Number(row.id),
      app_name: String(row.app_name),
      app_title: String(row.app_title),
      app_logo_url: String(row.app_logo_url),
      app_logo_width: Number(row.app_logo_width),
      primary_color: String(row.primary_color),
      footer_text: String(row.footer_text),
      pwa_enabled: Boolean(row.pwa_enabled),
      updated_at: new Date(row.updated_at).toISOString(),
    };
  });
}

export async function listClientUsers(
  dbName: string,
  host?: string | null,
  port?: number | null
): Promise<ClientUserRow[]> {
  return withClientPool(dbName, host, port, async (pool) => {
    const res = await pool.query(`
      SELECT
        p.id::text,
        p.full_name,
        p.email,
        p.profit_user,
        p.active,
        (p.password_hash IS NOT NULL AND p.password_hash <> '') AS has_password,
        COALESCE(
          ARRAY_AGG(r.name ORDER BY r.name) FILTER (WHERE r.name IS NOT NULL),
          '{}'::text[]
        ) AS roles,
        COALESCE(
          ARRAY_AGG(r.id::text ORDER BY r.name) FILTER (WHERE r.id IS NOT NULL),
          '{}'::text[]
        ) AS role_ids
      FROM profiles p
      LEFT JOIN user_roles ur ON ur.user_id = p.id
      LEFT JOIN roles r ON r.id = ur.role_id
      GROUP BY p.id
      ORDER BY p.active DESC, p.full_name ASC
    `);

    return res.rows.map((r) => ({
      id: String(r.id),
      full_name: String(r.full_name),
      email: String(r.email),
      profit_user: r.profit_user ?? null,
      active: Boolean(r.active),
      has_password: Boolean(r.has_password),
      roles: Array.isArray(r.roles) ? r.roles.map(String) : [],
      role_ids: Array.isArray(r.role_ids) ? r.role_ids.map(String) : [],
    }));
  });
}

export async function setClientUserPassword(
  dbName: string,
  userId: string,
  newPassword: string,
  host?: string | null,
  port?: number | null
): Promise<void> {
  if (!newPassword || newPassword.length < 6) {
    throw new Error('La contraseña debe tener al menos 6 caracteres.');
  }
  const hash = await bcrypt.hash(newPassword, 10);
  await withClientPool(dbName, host, port, async (pool) => {
    const res = await pool.query(
      `UPDATE profiles SET password_hash = $2, updated_at = now() WHERE id = $1`,
      [userId, hash]
    );
    if ((res.rowCount ?? 0) === 0) {
      throw new Error('Usuario no encontrado en la base de datos.');
    }
  });
}

export async function listClientRoles(
  dbName: string,
  host?: string | null,
  port?: number | null
): Promise<ClientRole[]> {
  return withClientPool(dbName, host, port, async (pool) => {
    const res = await pool.query(`
      SELECT
        r.id::text,
        r.name,
        COALESCE(r.permissions, '{}'::jsonb) AS permissions,
        COALESCE(ARRAY(SELECT x::text FROM unnest(COALESCE(r.branch_ids, '{}'::uuid[])) AS x), '{}'::text[]) AS branch_ids,
        COALESCE(r.warehouse_ids, '{}'::text[]) AS warehouse_ids,
        COUNT(DISTINCT ur.user_id)::int AS users_count,
        r.created_at::text,
        r.updated_at::text
      FROM roles r
      LEFT JOIN user_roles ur ON ur.role_id = r.id
      GROUP BY r.id
      ORDER BY r.name ASC
    `);

    return res.rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      permissions:
        r.permissions && typeof r.permissions === 'object'
          ? (r.permissions as Record<string, Record<string, boolean>>)
          : {},
      branch_ids: Array.isArray(r.branch_ids) ? r.branch_ids.map(String) : [],
      warehouse_ids: Array.isArray(r.warehouse_ids) ? r.warehouse_ids.map(String) : [],
      users_count: Number(r.users_count ?? 0),
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    }));
  });
}

export interface SaveClientRoleInput {
  id?: string | null;
  name: string;
  permissions: Record<string, Record<string, boolean>>;
  branch_ids: string[];
  warehouse_ids: string[];
}

export async function saveClientRole(
  dbName: string,
  input: SaveClientRoleInput,
  host?: string | null,
  port?: number | null
): Promise<ClientRole> {
  const name = input.name.trim();
  if (!name) {
    throw new Error('El nombre del rol es obligatorio.');
  }

  const cleanBranchIds = Array.from(
    new Set(
      (input.branch_ids || [])
        .map((s) => String(s).trim())
        .filter((s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s))
    )
  );
  const cleanWarehouseIds = Array.from(
    new Set((input.warehouse_ids || []).map((s) => String(s).trim()).filter(Boolean))
  );
  const cleanPerms = input.permissions && typeof input.permissions === 'object' ? input.permissions : {};

  return withClientPool(dbName, host, port, async (pool) => {
    let roleId = input.id?.trim() || '';

    if (roleId) {
      const res = await pool.query(
        `
        UPDATE roles
        SET
          name = $2,
          permissions = $3::jsonb,
          branch_ids = $4::uuid[],
          warehouse_ids = $5::text[],
          updated_at = now()
        WHERE id = $1::uuid
        RETURNING id::text
        `,
        [roleId, name, JSON.stringify(cleanPerms), cleanBranchIds, cleanWarehouseIds]
      );
      if ((res.rowCount ?? 0) === 0) {
        throw new Error('Rol no encontrado en la base de datos.');
      }
      roleId = String(res.rows[0].id);
    } else {
      const res = await pool.query(
        `
        INSERT INTO roles (name, permissions, branch_ids, warehouse_ids)
        VALUES ($1, $2::jsonb, $3::uuid[], $4::text[])
        RETURNING id::text
        `,
        [name, JSON.stringify(cleanPerms), cleanBranchIds, cleanWarehouseIds]
      );
      roleId = String(res.rows[0].id);
    }

    const rowRes = await pool.query(
      `
      SELECT
        r.id::text,
        r.name,
        COALESCE(r.permissions, '{}'::jsonb) AS permissions,
        COALESCE(ARRAY(SELECT x::text FROM unnest(COALESCE(r.branch_ids, '{}'::uuid[])) AS x), '{}'::text[]) AS branch_ids,
        COALESCE(r.warehouse_ids, '{}'::text[]) AS warehouse_ids,
        COUNT(DISTINCT ur.user_id)::int AS users_count,
        r.created_at::text,
        r.updated_at::text
      FROM roles r
      LEFT JOIN user_roles ur ON ur.role_id = r.id
      WHERE r.id = $1::uuid
      GROUP BY r.id
      `,
      [roleId]
    );
    const r = rowRes.rows[0];
    return {
      id: String(r.id),
      name: String(r.name),
      permissions:
        r.permissions && typeof r.permissions === 'object'
          ? (r.permissions as Record<string, Record<string, boolean>>)
          : {},
      branch_ids: Array.isArray(r.branch_ids) ? r.branch_ids.map(String) : [],
      warehouse_ids: Array.isArray(r.warehouse_ids) ? r.warehouse_ids.map(String) : [],
      users_count: Number(r.users_count ?? 0),
      created_at: String(r.created_at),
      updated_at: String(r.updated_at),
    };
  });
}

export async function deleteClientRole(
  dbName: string,
  roleId: string,
  host?: string | null,
  port?: number | null
): Promise<void> {
  await withClientPool(dbName, host, port, async (pool) => {
    const res = await pool.query(`DELETE FROM roles WHERE id = $1::uuid`, [roleId]);
    if ((res.rowCount ?? 0) === 0) {
      throw new Error('Rol no encontrado.');
    }
  });
}

export async function updateClientUserRoles(
  dbName: string,
  userId: string,
  roleIds: string[],
  active: boolean,
  host?: string | null,
  port?: number | null
): Promise<void> {
  const cleanRoleIds = Array.from(
    new Set(
      (roleIds || [])
        .map((s) => String(s).trim())
        .filter((s) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s))
    )
  );

  await withClientPool(dbName, host, port, async (pool) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const userRes = await client.query(
        `UPDATE profiles SET active = $2, updated_at = now() WHERE id = $1::uuid`,
        [userId, active]
      );
      if ((userRes.rowCount ?? 0) === 0) {
        throw new Error('Usuario no encontrado en la base de datos.');
      }

      await client.query(`DELETE FROM user_roles WHERE user_id = $1::uuid`, [userId]);

      if (cleanRoleIds.length > 0) {
        await client.query(
          `
          INSERT INTO user_roles (user_id, role_id)
          SELECT $1::uuid, r_id
          FROM unnest($2::uuid[]) AS r_id
          ON CONFLICT DO NOTHING
          `,
          [userId, cleanRoleIds]
        );
      }

      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  });
}

export interface ClientPrinter {
  id: string;
  name: string;
  ip_address: string;
  port: number;
  branch_id: string;
  branch_name: string | null;
  sublines: string[];
  is_active: boolean;
  created_at: string;
}

export async function listClientPrinters(
  dbName: string,
  host?: string | null,
  port?: number | null
): Promise<ClientPrinter[]> {
  return withClientPool(dbName, host, port, async (pool) => {
    const res = await pool.query(`
      SELECT
        p.id::text AS id,
        p.name,
        p.ip_address,
        p.port,
        p.branch_id::text AS branch_id,
        b.name AS branch_name,
        COALESCE(p.sublines, ARRAY[]::text[]) AS sublines,
        p.is_active,
        p.created_at::text AS created_at
      FROM printers p
      LEFT JOIN branches b ON b.id = p.branch_id
      ORDER BY b.name ASC NULLS LAST, p.name ASC
    `);
    return res.rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      ip_address: String(r.ip_address),
      port: Number(r.port ?? 9100),
      branch_id: String(r.branch_id),
      branch_name: r.branch_name ? String(r.branch_name) : null,
      sublines: Array.isArray(r.sublines) ? r.sublines.map(String) : [],
      is_active: Boolean(r.is_active),
      created_at: String(r.created_at),
    }));
  });
}

export async function saveClientPrinter(
  dbName: string,
  input: {
    id?: string | null;
    name: string;
    ip_address: string;
    port: number;
    branch_id: string;
    sublines: string[];
    is_active: boolean;
  },
  host?: string | null,
  port?: number | null
): Promise<void> {
  const cleanSublines = Array.from(
    new Set((input.sublines || []).map((s) => s.trim()).filter(Boolean))
  );
  const safePort = Number.isFinite(input.port) && input.port > 0 ? Math.trunc(input.port) : 9100;

  await withClientPool(dbName, host, port, async (pool) => {
    if (input.id) {
      await pool.query(
        `UPDATE printers
         SET name = $2, ip_address = $3, port = $4, branch_id = $5::uuid, sublines = $6::text[], is_active = $7
         WHERE id = $1::uuid`,
        [input.id, input.name.trim(), input.ip_address.trim(), safePort, input.branch_id, cleanSublines, input.is_active]
      );
    } else {
      await pool.query(
        `INSERT INTO printers (name, ip_address, port, branch_id, sublines, is_active)
         VALUES ($1, $2, $3, $4::uuid, $5::text[], $6)`,
        [input.name.trim(), input.ip_address.trim(), safePort, input.branch_id, cleanSublines, input.is_active]
      );
    }
  });
}

export async function deleteClientPrinter(
  dbName: string,
  printerId: string,
  host?: string | null,
  port?: number | null
): Promise<void> {
  await withClientPool(dbName, host, port, async (pool) => {
    const res = await pool.query(`DELETE FROM printers WHERE id = $1::uuid`, [printerId]);
    if ((res.rowCount ?? 0) === 0) {
      throw new Error('Impresora no encontrada.');
    }
  });
}

export interface ClientIntegration {
  id: string;
  provider: string | null;
  category: string | null;
  name: string | null;
  description: string | null;
  environment: string | null;
  base_url: string | null;
  is_active: boolean;
  credentials: Record<string, any>;
  options: Record<string, any>;
  last_tested_at: string | null;
  last_test_status: string | null;
  last_test_message: string | null;
  updated_at: string;
}

export async function listClientIntegrations(
  dbName: string,
  host?: string | null,
  port?: number | null
): Promise<ClientIntegration[]> {
  return withClientPool(dbName, host, port, async (pool) => {
    const res = await pool.query(`
      SELECT
        id,
        provider,
        category,
        name,
        description,
        environment,
        base_url,
        is_active,
        credentials,
        options,
        last_tested_at::text AS last_tested_at,
        last_test_status,
        last_test_message,
        updated_at::text AS updated_at
      FROM api_integrations
      ORDER BY id ASC
    `);
    return res.rows.map((r) => ({
      id: String(r.id),
      provider: r.provider ?? null,
      category: r.category ?? null,
      name: r.name ?? null,
      description: r.description ?? null,
      environment: r.environment ?? null,
      base_url: r.base_url ?? null,
      is_active: Boolean(r.is_active),
      credentials: r.credentials && typeof r.credentials === 'object' ? r.credentials : {},
      options: r.options && typeof r.options === 'object' ? r.options : {},
      last_tested_at: r.last_tested_at ?? null,
      last_test_status: r.last_test_status ?? null,
      last_test_message: r.last_test_message ?? null,
      updated_at: String(r.updated_at),
    }));
  });
}

export async function saveClientIntegration(
  dbName: string,
  input: {
    id: string;
    provider?: string | null;
    category?: string | null;
    name?: string | null;
    description?: string | null;
    environment?: string | null;
    base_url?: string | null;
    is_active: boolean;
    credentials: Record<string, any>;
    options: Record<string, any>;
  },
  host?: string | null,
  port?: number | null
): Promise<void> {
  await withClientPool(dbName, host, port, async (pool) => {
    await pool.query(
      `INSERT INTO api_integrations (
         id, provider, category, name, description, environment, base_url, is_active, credentials, options, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, now())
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
         updated_at = now()`,
      [
        input.id.trim(),
        input.provider?.trim() || null,
        input.category?.trim() || null,
        input.name?.trim() || null,
        input.description?.trim() || null,
        input.environment?.trim() || 'production',
        input.base_url?.trim() || null,
        input.is_active,
        JSON.stringify(input.credentials || {}),
        JSON.stringify(input.options || {}),
      ]
    );
  });
}

export async function deleteClientIntegration(
  dbName: string,
  integrationId: string,
  host?: string | null,
  port?: number | null
): Promise<void> {
  await withClientPool(dbName, host, port, async (pool) => {
    const res = await pool.query(`DELETE FROM api_integrations WHERE id = $1`, [integrationId]);
    if ((res.rowCount ?? 0) === 0) {
      throw new Error('Integración no encontrada.');
    }
  });
}
