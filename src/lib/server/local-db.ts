import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';
import { env } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';

const { Pool } = pg;

export interface TenantContext {
  companyId?: string;
  companyCode: string;
  dbName: string;
  dbHost?: string | null;
  dbPort?: number | null;
  appDomain?: string | null;
  isPlatformOwner?: boolean;
}

interface TenantCatalogEntry extends TenantContext {
  status: string;
}

const tenantStorage = new AsyncLocalStorage<TenantContext>();
const tenantPools = new Map<string, pg.Pool>();
let saasPool: pg.Pool | null = null;
let cachedTenants: { items: TenantCatalogEntry[]; expiresAt: number } | null = null;

const TENANT_CATALOG_TTL_MS = 10_000;

export function isLocalMode(): boolean {
  if (env.MODE?.trim().toLowerCase() === 'local') return true;
  if (!publicEnv.PUBLIC_SUPABASE_URL?.trim()) return true;
  if (!env.SUPABASE_SERVICE_ROLE_KEY?.trim()) return true;
  return false;
}

export function runWithTenantContext<T>(ctx: TenantContext, fn: () => T): T {
  return tenantStorage.run(ctx, fn);
}

export function getActiveTenant(): TenantContext | null {
  return tenantStorage.getStore() ?? null;
}

export function getTenantCacheKey(): string {
  const active = getActiveTenant();
  if (active?.companyCode) return active.companyCode.trim().toLowerCase();
  const envCode = env.COMPANY_CODE?.trim().toLowerCase();
  if (envCode) return envCode;
  return 'default';
}

export function clearTenantResolverCache(): void {
  cachedTenants = null;
}

export async function closeTenantPoolByDbName(dbName: string): Promise<void> {
  const target = dbName.trim().toLowerCase();
  if (!target) return;

  for (const [connStr, pool] of Array.from(tenantPools.entries())) {
    try {
      const parsed = new URL(connStr);
      const pathDb = parsed.pathname.replace(/^\/+/, '').trim().toLowerCase();
      if (pathDb === target) {
        tenantPools.delete(connStr);
        await pool.end().catch(() => {});
      }
    } catch {
      // Ignorar URLs malformadas
    }
  }
}

function getBaseLocalUrl(): string {
  const raw = (env.LOCAL_PG_URL || env.SAAS_PG_URL || '').trim();
  if (!raw) {
    throw new Error('LOCAL_PG_URL no está definido en las variables de entorno.');
  }
  return raw;
}

function getOrCreatePool(connectionString: string, maxConns = 8): pg.Pool {
  let pool = tenantPools.get(connectionString);
  if (!pool) {
    pool = new Pool({
      connectionString,
      max: maxConns,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });
    tenantPools.set(connectionString, pool);
  }
  return pool;
}

function normalizeHostname(rawHost: string | null | undefined): string {
  if (!rawHost) return '';
  const first = String(rawHost).split(',')[0].trim().toLowerCase();
  const withoutProto = first.replace(/^https?:\/\//, '').split('/')[0];
  return withoutProto.split(':')[0].trim();
}

function buildFallbackTenantFromEnv(): TenantContext | null {
  const baseUrl = (env.LOCAL_PG_URL || env.SAAS_PG_URL || '').trim();
  if (!baseUrl) return null;
  try {
    const parsed = new URL(baseUrl);
    const dbName = parsed.pathname.replace(/^\/+/, '').trim() || 'sync2k_local';
    const companyCode =
      env.COMPANY_CODE?.trim().toLowerCase() ||
      (dbName.startsWith('sync2k_') && dbName !== 'sync2k_local'
        ? dbName.slice('sync2k_'.length)
        : 'default');
    return {
      companyCode,
      dbName,
      dbHost: parsed.hostname,
      dbPort: parsed.port ? Number(parsed.port) : 5432,
      appDomain: null,
    };
  } catch {
    return null;
  }
}

async function loadTenantCatalog(): Promise<TenantCatalogEntry[]> {
  const now = Date.now();
  if (cachedTenants && cachedTenants.expiresAt > now) {
    return cachedTenants.items;
  }

  try {
    const pool = getSaasPool();
    const res = await pool.query(`
      SELECT
        id::text AS id,
        LOWER(TRIM(code)) AS code,
        TRIM(db_name) AS db_name,
        NULLIF(TRIM(db_host), '') AS db_host,
        COALESCE(db_port, 5432) AS db_port,
        NULLIF(TRIM(app_domain), '') AS app_domain,
        COALESCE(is_platform_owner, false) AS is_platform_owner,
        status
      FROM companies
      WHERE db_name IS NOT NULL AND TRIM(db_name) <> ''
      ORDER BY is_platform_owner DESC, created_at ASC
    `);
    const items: TenantCatalogEntry[] = res.rows.map((r) => ({
      companyId: String(r.id),
      companyCode: String(r.code),
      dbName: String(r.db_name),
      dbHost: r.db_host ? String(r.db_host) : null,
      dbPort: Number(r.db_port || 5432),
      appDomain: r.app_domain ? String(r.app_domain) : null,
      isPlatformOwner: Boolean(r.is_platform_owner),
      status: String(r.status || 'active'),
    }));
    cachedTenants = { items, expiresAt: now + TENANT_CATALOG_TTL_MS };
    return items;
  } catch {
    return cachedTenants?.items ?? [];
  }
}

export async function resolveTenantForHost(
  hostHeader: string | null | undefined
): Promise<TenantContext | null> {
  const host = normalizeHostname(hostHeader);
  const catalog = await loadTenantCatalog();

  if (catalog.length > 0) {
    // 1. Coincidencia exacta por app_domain (soporta lista separada por coma o espacio)
    if (host) {
      for (const entry of catalog) {
        if (!entry.appDomain) continue;
        const domains = entry.appDomain
          .split(/[,\s]+/)
          .map((d) => normalizeHostname(d))
          .filter(Boolean);
        if (domains.includes(host)) {
          return entry;
        }
      }

      // 2. Subdominios automáticos en desarrollo/local: <codigo>.localhost
      if (host.endsWith('.localhost')) {
        const sub = host.slice(0, -'.localhost'.length).split('.').pop()?.trim().toLowerCase();
        if (sub) {
          const bySub = catalog.find((e) => e.companyCode === sub);
          if (bySub) return bySub;
        }
      }
    }

    // 3. Fallback por COMPANY_CODE configurado en entorno
    const envCode = env.COMPANY_CODE?.trim().toLowerCase();
    if (envCode) {
      const byEnv = catalog.find((e) => e.companyCode === envCode);
      if (byEnv) return byEnv;
    }

    // 4. Fallback por nombre de BD en LOCAL_PG_URL
    const envFallback = buildFallbackTenantFromEnv();
    if (envFallback?.dbName) {
      const byDb = catalog.find((e) => e.dbName.toLowerCase() === envFallback.dbName.toLowerCase());
      if (byDb) return byDb;
    }
  }

  return buildFallbackTenantFromEnv();
}

export function isSeparateSaasDb(): boolean {
  const saasUrl = env.SAAS_PG_URL?.trim();
  const localUrl = env.LOCAL_PG_URL?.trim();
  return Boolean(saasUrl && saasUrl !== localUrl);
}

export function getSaasPool(): pg.Pool {
  const rawUrl = (env.SAAS_PG_URL || env.LOCAL_PG_URL || '').trim();
  if (!rawUrl) {
    throw new Error('SAAS_PG_URL / LOCAL_PG_URL no está definido en las variables de entorno.');
  }
  if (!saasPool) {
    saasPool = new Pool({
      connectionString: rawUrl,
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });
  }
  return saasPool;
}

export function getLocalPool(): pg.Pool {
  const baseStr = getBaseLocalUrl();
  const tenant = getActiveTenant();

  if (!tenant?.dbName) {
    return getOrCreatePool(baseStr, 10);
  }

  try {
    const parsed = new URL(baseStr);
    parsed.pathname = `/${tenant.dbName}`;
    if (tenant.dbHost && tenant.dbHost.trim()) {
      parsed.hostname = tenant.dbHost.trim();
    }
    if (tenant.dbPort && Number.isFinite(tenant.dbPort) && tenant.dbPort > 0) {
      parsed.port = String(Math.trunc(tenant.dbPort));
    }
    return getOrCreatePool(parsed.toString(), 8);
  } catch {
    return getOrCreatePool(baseStr, 10);
  }
}

/**
 * Función útil para consultas rápidas sin preocuparse por la liberación del cliente
 */
export async function queryLocalDb(text: string, params?: any[]) {
  const pool = getLocalPool();
  return pool.query(text, params);
}

export async function querySaasDb(text: string, params?: any[]) {
  const pool = getSaasPool();
  return pool.query(text, params);
}

export const queryLocal = queryLocalDb;
