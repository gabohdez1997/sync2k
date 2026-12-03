import pg from 'pg';
import { env } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';

const { Pool } = pg;

export function isLocalMode(): boolean {
  if (env.MODE?.trim().toLowerCase() === 'local') return true;
  if (!publicEnv.PUBLIC_SUPABASE_URL?.trim()) return true;
  if (!env.SUPABASE_SERVICE_ROLE_KEY?.trim()) return true;
  return false;
}

// Singletons de Pools para la instancia SvelteKit
let localPool: pg.Pool | null = null;
let saasPool: pg.Pool | null = null;

export function getLocalPool(): pg.Pool {
  if (!localPool) {
    if (!env.LOCAL_PG_URL) {
      throw new Error('LOCAL_PG_URL no está definido en las variables de entorno.');
    }
    localPool = new Pool({
      connectionString: env.LOCAL_PG_URL,
      // Configuración extra para estabilidad
      max:         10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });
  }
  return localPool;
}

export function isSeparateSaasDb(): boolean {
  const saasUrl = env.SAAS_PG_URL?.trim();
  const localUrl = env.LOCAL_PG_URL?.trim();
  return Boolean(saasUrl && saasUrl !== localUrl);
}

export function getSaasPool(): pg.Pool {
  if (!isSeparateSaasDb()) {
    return getLocalPool();
  }
  if (!saasPool) {
    saasPool = new Pool({
      connectionString: env.SAAS_PG_URL!.trim(),
      max: 5,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000,
    });
  }
  return saasPool;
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
