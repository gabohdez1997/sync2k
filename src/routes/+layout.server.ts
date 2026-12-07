import { env as publicEnv } from '$env/dynamic/public';
import { isLocalMode } from '$lib/server/local-db';
import { getSystemSettings } from '$lib/server/settings';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = async ({ locals, fetch }) => {
  const systemSettings = await getSystemSettings(fetch);
  const localMode = isLocalMode();

  return {
    session: locals.session,
    profile: locals.profile,
    systemSettings,
    isLocalMode: localMode,
    tenantCode: locals.tenant?.companyCode ?? null,
    publicSupabaseUrl: localMode ? '' : (publicEnv.PUBLIC_SUPABASE_URL || ''),
  };
};
