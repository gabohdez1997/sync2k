// src/lib/server/supabase.ts
// Cliente Supabase del lado del SERVIDOR (service_role — bypasa RLS)
// En MODE=local (o sin credenciales Supabase), delega al adaptador PostgreSQL local.
// NUNCA exportar al cliente/browser

import { createClient } from '@supabase/supabase-js';
import { env as privateEnv } from '$env/dynamic/private';
import { env as publicEnv } from '$env/dynamic/public';
import { isLocalMode } from '$lib/server/local-db';
import { createLocalSupabaseAdmin } from '$lib/server/local-supabase-adapter';

const getEnv = (key: string, dynamicValue?: string) => {
  return dynamicValue || (typeof process !== 'undefined' ? process.env[key] : '') || '';
};

let _cachedAdminClient: any = null;
let _cachedLocalAdapter: any = null;

/**
 * Obtiene el cliente administrativo de Supabase o su equivalente local en PostgreSQL.
 */
export function getSupabaseAdmin(fetchFn?: typeof fetch) {
  if (isLocalMode()) {
    if (!_cachedLocalAdapter) {
      _cachedLocalAdapter = createLocalSupabaseAdmin();
    }
    return _cachedLocalAdapter;
  }

  const supabaseUrl = getEnv('PUBLIC_SUPABASE_URL', publicEnv.PUBLIC_SUPABASE_URL);
  const supabaseServiceKey = getEnv('SUPABASE_SERVICE_ROLE_KEY', privateEnv.SUPABASE_SERVICE_ROLE_KEY);

  if (!supabaseUrl) console.warn('[SUPABASE] URL de Supabase no definida.');
  if (!supabaseServiceKey) {
    console.error('[SUPABASE] SERVICE ROLE KEY no definida. Las operaciones administrativas fallarán.');
  }

  if (fetchFn) {
    return createClient(supabaseUrl, supabaseServiceKey, {
      global: { fetch: fetchFn },
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }

  if (!_cachedAdminClient) {
    _cachedAdminClient = createClient(supabaseUrl, supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false,
      },
    });
  }

  return _cachedAdminClient;
}

// Exportar un Proxy perezoso para mantener compatibilidad sin instanciación ansiosa
export const supabaseAdmin = new Proxy(
  {},
  {
    get(_target, prop) {
      const client = getSupabaseAdmin();
      const value = client[prop];
      return typeof value === 'function' ? value.bind(client) : value;
    },
  }
) as any;
