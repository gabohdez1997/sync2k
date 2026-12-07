import { error, fail, redirect } from '@sveltejs/kit';
import { hasPermission, type CRUD, type Profile } from '$lib/server/auth';

export type SuperAdminModule = 'saas_dashboard' | 'saas_companies' | 'saas_payments';

export function canAccessSuperAdmin(
  locals: App.Locals,
  mod: SuperAdminModule,
  action: keyof CRUD = 'read'
): boolean {
  return Boolean(
    locals.profile &&
      locals.tenant?.isPlatformOwner &&
      hasPermission(locals.profile, mod, action)
  );
}

export function assertSuperAdminLoad(
  locals: App.Locals,
  mod: SuperAdminModule,
  action: keyof CRUD = 'read'
): Profile {
  if (!locals.profile) {
    redirect(303, '/');
  }
  if (!canAccessSuperAdmin(locals, mod, action)) {
    error(403, {
      message: 'Acceso restringido a SuperAdmin de la plataforma.',
    });
  }
  return locals.profile;
}

export function assertSuperAdminAction(
  locals: App.Locals,
  mod: SuperAdminModule,
  action: keyof CRUD = 'update'
): { ok: true; profile: Profile } | { ok: false; response: ReturnType<typeof fail> } {
  if (!locals.profile) {
    return {
      ok: false,
      response: fail(401, { error: 'Sesión expirada.' }),
    };
  }
  if (!canAccessSuperAdmin(locals, mod, action)) {
    return {
      ok: false,
      response: fail(403, {
        error: 'No tienes permisos de SuperAdmin para realizar esta acción.',
      }),
    };
  }
  return { ok: true, profile: locals.profile };
}
