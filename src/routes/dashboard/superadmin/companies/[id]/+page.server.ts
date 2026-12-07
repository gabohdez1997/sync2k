import { error, fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { formatPgError, getCompanyById } from '$lib/server/saas';
import { provisionClientDatabase, upsertClientAdminUser } from '$lib/server/provisioning';
import { saveLocalUpload } from '$lib/server/storage';
import {
  assertSuperAdminAction,
  assertSuperAdminLoad,
} from '$lib/server/superadmin-guard';
import {
  deleteClientBranch,
  deleteClientIntegration,
  deleteClientPrinter,
  deleteClientRole,
  getClientBranchById,
  getClientSystemSettings,
  listClientBranches,
  listClientIntegrations,
  listClientPrinters,
  listClientRoles,
  listClientUsers,
  saveClientBranch,
  saveClientIntegration,
  saveClientPrinter,
  saveClientRole,
  saveClientSystemSettings,
  setClientUserPassword,
  testBranchAgentConnection,
  updateClientUserRoles,
} from '$lib/server/client-admin';

export const load: PageServerLoad = async ({ params, locals }) => {
  assertSuperAdminLoad(locals, 'saas_companies', 'read');

  try {
    const company = await getCompanyById(params.id, { inspectDbs: true });
    if (!company) {
      error(404, { message: 'Empresa no encontrada.' });
    }

    if (!company.db_name || !company.dbInspection?.reachable) {
      return {
        company,
        branches: [],
        settings: null,
        users: [],
        roles: [],
        printers: [],
        integrations: [],
        pgError: null,
      };
    }

    const [branches, settings, users, roles, printers, integrations] = await Promise.all([
      listClientBranches(company.db_name, company.db_host, company.db_port),
      getClientSystemSettings(company.db_name, company.db_host, company.db_port),
      listClientUsers(company.db_name, company.db_host, company.db_port),
      listClientRoles(company.db_name, company.db_host, company.db_port),
      listClientPrinters(company.db_name, company.db_host, company.db_port),
      listClientIntegrations(company.db_name, company.db_host, company.db_port),
    ]);

    return {
      company,
      branches,
      settings,
      users,
      roles,
      printers,
      integrations,
      pgError: null,
    };
  } catch (err: any) {
    if (err?.status === 404) throw err;
    return {
      company: null,
      branches: [],
      settings: null,
      users: [],
      roles: [],
      printers: [],
      integrations: [],
      pgError: formatPgError(err),
    };
  }
};

export const actions: Actions = {
  provisionDatabase: async ({ params, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    try {
      const company = await getCompanyById(params.id);
      if (!company) return fail(404, { error: 'Empresa no encontrada.' });
      const { dbName } = await provisionClientDatabase(company);
      return {
        success: true,
        message: `Base de datos "${dbName}" aprovisionada y sincronizada.`,
      };
    } catch (err) {
      return fail(500, { error: formatPgError(err).message });
    }
  },

  saveBranch: async ({ params, request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;

    const formData = await request.formData();
    const branchId = (formData.get('branchId') as string)?.trim() || null;
    const name = (formData.get('name') as string)?.trim() || '';
    const business_name = (formData.get('business_name') as string)?.trim() || null;
    const rif = (formData.get('rif') as string)?.trim() || null;
    const address = (formData.get('address') as string)?.trim() || null;
    const phone = (formData.get('phone') as string)?.trim() || null;
    const agent_url = (formData.get('agent_url') as string)?.trim() || null;
    const agent_token = (formData.get('agent_token') as string)?.trim() || null;
    const profit_branch_codes = (formData.get('profit_branch_codes') as string)?.trim() || '01';
    const profit_server_id = (formData.get('profit_server_id') as string)?.trim() || null;
    const local_dns_alias = (formData.get('local_dns_alias') as string)?.trim() || null;
    const default_warehouse = (formData.get('default_warehouse') as string)?.trim() || '01';
    const default_seller = (formData.get('default_seller') as string)?.trim() || '01';
    const allow_decimals_units = (formData.get('allow_decimals_units') as string)?.trim() || '';
    const active = formData.get('active') !== 'false';
    const sort_order = Math.trunc(Number(formData.get('sort_order') ?? 0));

    const sql_server = (formData.get('sql_server') as string)?.trim();
    const sql_database = (formData.get('sql_database') as string)?.trim();
    const sql_portRaw = (formData.get('sql_port') as string)?.trim();
    const sql_port = sql_portRaw ? Number(sql_portRaw) : undefined;
    const sql_user = (formData.get('sql_user') as string)?.trim();
    const sql_password = (formData.get('sql_password') as string) || undefined;

    if (!name) {
      return fail(400, { error: 'El nombre de la sucursal es obligatorio.' });
    }

    try {
      const company = await getCompanyById(params.id);
      if (!company || !company.db_name) {
        return fail(400, { error: 'La empresa no tiene base de datos aprovisionada.' });
      }

      if (!branchId && !company.is_platform_owner) {
        const maxBranches = company.summary.limits.maxBranches;
        if (maxBranches !== null && maxBranches > 0) {
          const existing = await listClientBranches(company.db_name, company.db_host, company.db_port);
          if (existing.length >= maxBranches) {
            return fail(400, {
              error: `Esta empresa alcanzó el límite de ${maxBranches} sucursal(es) de su plan actual.`,
            });
          }
        }
      }

      let logo_url = (formData.get('logo_url_current') as string)?.trim() || null;
      const logoFile = formData.get('logo_file');
      if (logoFile instanceof File && logoFile.size > 0) {
        logo_url = await saveLocalUpload(logoFile, 'logos');
      }

      await saveClientBranch(
        company.db_name,
        company.id,
        {
          id: branchId,
          name,
          business_name,
          rif,
          address,
          phone,
          logo_url,
          agent_url,
          agent_token,
          profit_branch_codes,
          profit_server_id,
          local_dns_alias,
          default_warehouse,
          default_seller,
          allow_decimals_units,
          sql_server,
          sql_database,
          sql_port,
          sql_user,
          sql_password,
          active,
          sort_order,
        },
        company.db_host,
        company.db_port
      );

      return {
        success: true,
        message: branchId ? 'Sucursal actualizada correctamente.' : 'Sucursal creada correctamente.',
      };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  deleteBranch: async ({ params, request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const branchId = (formData.get('branchId') as string)?.trim();
    if (!branchId) return fail(400, { error: 'ID de sucursal requerido.' });

    try {
      const company = await getCompanyById(params.id);
      if (!company || !company.db_name) {
        return fail(400, { error: 'Base de datos del cliente no disponible.' });
      }
      await deleteClientBranch(company.db_name, company.id, branchId, company.db_host, company.db_port);
      return { success: true, message: 'Sucursal eliminada.' };
    } catch (err) {
      return fail(500, { error: formatPgError(err).message });
    }
  },

  testConnection: async ({ params, request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const branchId = (formData.get('branchId') as string)?.trim();
    if (!branchId) return fail(400, { error: 'ID de sucursal requerido.' });

    try {
      const company = await getCompanyById(params.id);
      if (!company || !company.db_name) {
        return fail(400, { error: 'Base de datos del cliente no disponible.' });
      }
      const branch = await getClientBranchById(company.db_name, branchId, company.db_host, company.db_port);
      if (!branch) return fail(404, { error: 'Sucursal no encontrada.' });

      const result = await testBranchAgentConnection(branch);
      if (!result.ok) {
        return fail(400, { error: `${result.message} (${result.latencyMs}ms)` });
      }
      return {
        success: true,
        message: `${branch.name}: ${result.message} (${result.latencyMs}ms)`,
        testedBranchId: branch.id,
      };
    } catch (err) {
      return fail(500, { error: formatPgError(err).message });
    }
  },

  saveSettings: async ({ params, request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const app_name = (formData.get('app_name') as string)?.trim() || '';
    const app_title = (formData.get('app_title') as string)?.trim() || '';
    const primary_color = (formData.get('primary_color') as string)?.trim() || '#3b82f6';
    const footer_text = (formData.get('footer_text') as string)?.trim() || '';
    const app_logo_width = Number(formData.get('app_logo_width') ?? 200);
    const pwa_enabled = formData.get('pwa_enabled') === 'true';

    if (!app_name || !app_title) {
      return fail(400, { error: 'Nombre de la aplicación y título del navegador son obligatorios.' });
    }

    try {
      const company = await getCompanyById(params.id);
      if (!company || !company.db_name) {
        return fail(400, { error: 'Base de datos del cliente no disponible.' });
      }

      let app_logo_url = (formData.get('app_logo_url_current') as string)?.trim() || '/logo.png';
      const logoFile = formData.get('app_logo_file');
      if (logoFile instanceof File && logoFile.size > 0) {
        app_logo_url = await saveLocalUpload(logoFile, 'logos');
      }

      await saveClientSystemSettings(
        company.db_name,
        company.id,
        {
          app_name,
          app_title,
          app_logo_url,
          app_logo_width,
          primary_color,
          footer_text,
          pwa_enabled,
        },
        company.db_host,
        company.db_port
      );

      return { success: true, message: 'Parametrización y branding guardados.' };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  createAdminUser: async ({ params, request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const email = (formData.get('email') as string)?.trim().toLowerCase() || '';
    const password = (formData.get('password') as string) || '';
    const fullName = (formData.get('full_name') as string)?.trim() || 'Administrador';
    const profitUser = (formData.get('profit_user') as string)?.trim() || 'PROFIT';

    if (!email || password.length < 6) {
      return fail(400, { error: 'Ingresa correo válido y contraseña de al menos 6 caracteres.' });
    }

    try {
      const company = await getCompanyById(params.id);
      if (!company || !company.db_name) {
        return fail(400, { error: 'Base de datos del cliente no disponible.' });
      }
      await upsertClientAdminUser(
        company.db_name,
        { email, password, fullName, profitUser },
        company.db_host,
        company.db_port
      );
      return { success: true, message: `Administrador "${email}" guardado en ${company.db_name}.` };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  resetUserPassword: async ({ params, request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const userId = (formData.get('user_id') as string)?.trim() || '';
    const password = (formData.get('password') as string) || '';

    if (!userId || password.length < 6) {
      return fail(400, { error: 'La contraseña debe tener al menos 6 caracteres.' });
    }

    try {
      const company = await getCompanyById(params.id);
      if (!company || !company.db_name) {
        return fail(400, { error: 'Base de datos del cliente no disponible.' });
      }
      await setClientUserPassword(company.db_name, userId, password, company.db_host, company.db_port);
      return { success: true, message: 'Contraseña local actualizada correctamente.' };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  saveRole: async ({ params, request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const roleId = (formData.get('role_id') as string)?.trim() || '';
    const name = (formData.get('name') as string)?.trim() || '';
    const permissionsJson = (formData.get('permissions_json') as string) || '{}';
    const branchIdsJson = (formData.get('branch_ids_json') as string) || '[]';
    const warehouseRaw = (formData.get('warehouse_ids_raw') as string) || '';

    if (!name) {
      return fail(400, { error: 'El nombre del rol es obligatorio.' });
    }

    let permissions: Record<string, Record<string, boolean>> = {};
    let branchIds: string[] = [];
    try {
      const parsedPerms = JSON.parse(permissionsJson);
      if (parsedPerms && typeof parsedPerms === 'object') {
        permissions = parsedPerms;
      }
      const parsedBranches = JSON.parse(branchIdsJson);
      if (Array.isArray(parsedBranches)) {
        branchIds = parsedBranches.map(String);
      }
    } catch {
      return fail(400, { error: 'Formato inválido en permisos o sucursales.' });
    }

    const warehouseIds = warehouseRaw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      const company = await getCompanyById(params.id);
      if (!company || !company.db_name) {
        return fail(400, { error: 'Base de datos del cliente no disponible.' });
      }
      const saved = await saveClientRole(
        company.db_name,
        {
          id: roleId || null,
          name,
          permissions,
          branch_ids: branchIds,
          warehouse_ids: warehouseIds,
        },
        company.db_host,
        company.db_port
      );
      return {
        success: true,
        roleId: saved.id,
        message: roleId ? `Rol "${saved.name}" actualizado.` : `Rol "${saved.name}" creado.`,
      };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  deleteRole: async ({ params, request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const roleId = (formData.get('role_id') as string)?.trim() || '';

    if (!roleId) {
      return fail(400, { error: 'ID de rol inválido.' });
    }

    try {
      const company = await getCompanyById(params.id);
      if (!company || !company.db_name) {
        return fail(400, { error: 'Base de datos del cliente no disponible.' });
      }
      await deleteClientRole(company.db_name, roleId, company.db_host, company.db_port);
      return { success: true, message: 'Rol eliminado correctamente.' };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  updateUserRoles: async ({ params, request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const userId = (formData.get('user_id') as string)?.trim() || '';
    const active = formData.get('active') === 'on' || formData.get('active') === 'true';
    const roleIdsJson = formData.get('role_ids_json') as string | null;

    if (!userId) {
      return fail(400, { error: 'ID de usuario inválido.' });
    }

    let roleIds: string[] = [];
    if (roleIdsJson !== null) {
      try {
        const parsed = JSON.parse(roleIdsJson);
        if (Array.isArray(parsed)) roleIds = parsed.map(String);
      } catch {
        return fail(400, { error: 'Formato inválido de roles.' });
      }
    } else {
      roleIds = formData.getAll('role_ids').map(String);
    }

    try {
      const company = await getCompanyById(params.id);
      if (!company || !company.db_name) {
        return fail(400, { error: 'Base de datos del cliente no disponible.' });
      }
      await updateClientUserRoles(
        company.db_name,
        userId,
        roleIds,
        active,
        company.db_host,
        company.db_port
      );
      return { success: true, message: 'Roles y estado del usuario actualizados.' };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  savePrinter: async ({ params, request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const printerId = (formData.get('printerId') as string)?.trim() || null;
    const name = (formData.get('name') as string)?.trim() || '';
    const ip_address = (formData.get('ip_address') as string)?.trim() || '';
    const portNum = Number(formData.get('port') ?? 9100);
    const branch_id = (formData.get('branch_id') as string)?.trim() || '';
    const sublinesRaw = (formData.get('sublines') as string) || '';
    const is_active = formData.get('is_active') === 'on' || formData.get('is_active') === 'true';

    if (!name || !ip_address || !branch_id) {
      return fail(400, { error: 'Nombre, IP y sucursal de la impresora son obligatorios.' });
    }

    try {
      const company = await getCompanyById(params.id);
      if (!company || !company.db_name) {
        return fail(400, { error: 'Base de datos del cliente no disponible.' });
      }
      await saveClientPrinter(
        company.db_name,
        {
          id: printerId,
          name,
          ip_address,
          port: portNum,
          branch_id,
          sublines: sublinesRaw.split(',').map((s) => s.trim()).filter(Boolean),
          is_active,
        },
        company.db_host,
        company.db_port
      );
      return {
        success: true,
        message: printerId ? `Impresora "${name}" actualizada.` : `Impresora "${name}" registrada.`,
      };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  deletePrinter: async ({ params, request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const printerId = (formData.get('printerId') as string)?.trim() || '';
    if (!printerId) return fail(400, { error: 'ID de impresora inválido.' });

    try {
      const company = await getCompanyById(params.id);
      if (!company || !company.db_name) {
        return fail(400, { error: 'Base de datos del cliente no disponible.' });
      }
      await deleteClientPrinter(company.db_name, printerId, company.db_host, company.db_port);
      return { success: true, message: 'Impresora eliminada.' };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  saveIntegration: async ({ params, request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const id = (formData.get('id') as string)?.trim() || '';
    const provider = (formData.get('provider') as string)?.trim() || null;
    const category = (formData.get('category') as string)?.trim() || null;
    const name = (formData.get('name') as string)?.trim() || null;
    const description = (formData.get('description') as string)?.trim() || null;
    const environment = (formData.get('environment') as string)?.trim() || 'production';
    const base_url = (formData.get('base_url') as string)?.trim() || null;
    const is_active = formData.get('is_active') === 'on' || formData.get('is_active') === 'true';
    const credentialsRaw = ((formData.get('credentials_json') as string) || '{}').trim() || '{}';
    const optionsRaw = ((formData.get('options_json') as string) || '{}').trim() || '{}';

    if (!id) {
      return fail(400, { error: 'El identificador (ID) de la integración es obligatorio.' });
    }

    let credentials: Record<string, any>;
    let options: Record<string, any>;
    try {
      credentials = JSON.parse(credentialsRaw);
      options = JSON.parse(optionsRaw);
    } catch {
      return fail(400, { error: 'Las credenciales u opciones deben tener formato JSON válido.' });
    }

    try {
      const company = await getCompanyById(params.id);
      if (!company || !company.db_name) {
        return fail(400, { error: 'Base de datos del cliente no disponible.' });
      }
      await saveClientIntegration(
        company.db_name,
        {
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
        },
        company.db_host,
        company.db_port
      );
      return { success: true, message: `Integración "${name || id}" guardada.` };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  deleteIntegration: async ({ params, request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const id = (formData.get('id') as string)?.trim() || '';
    if (!id) return fail(400, { error: 'ID de integración inválido.' });

    try {
      const company = await getCompanyById(params.id);
      if (!company || !company.db_name) {
        return fail(400, { error: 'Base de datos del cliente no disponible.' });
      }
      await deleteClientIntegration(company.db_name, id, company.db_host, company.db_port);
      return { success: true, message: 'Integración eliminada.' };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },
};
