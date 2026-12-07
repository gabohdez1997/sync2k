import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { verifyCurrentUserPassword } from '$lib/server/auth';
import { querySaasDb } from '$lib/server/local-db';
import {
  assertSuperAdminAction,
  assertSuperAdminLoad,
  canAccessSuperAdmin,
} from '$lib/server/superadmin-guard';
import {
  createCompany,
  deleteCompanyRecord,
  deletePaymentMethod,
  formatPgError,
  getCompanyById,
  listCompaniesWithSubscriptions,
  listPaymentMethods,
  listPlans,
  setCompanyStatus,
  togglePlanActive,
  updateCompany,
  upsertCompanySubscription,
  upsertPaymentMethod,
  upsertPlan,
  type BillingCycle,
  type CompanyStatus,
  type SubscriptionStatus,
} from '$lib/server/saas';
import {
  dropClientDatabase,
  provisionClientDatabase,
  syncAllClientDatabasesSchema,
  upsertClientAdminUser,
} from '$lib/server/provisioning';
import { saveLocalUpload } from '$lib/server/storage';

export const load: PageServerLoad = async ({ locals }) => {
  assertSuperAdminLoad(locals, 'saas_companies', 'read');

  const canCreate = canAccessSuperAdmin(locals, 'saas_companies', 'create');
  const canUpdate = canAccessSuperAdmin(locals, 'saas_companies', 'update');
  const canDelete = canAccessSuperAdmin(locals, 'saas_companies', 'delete');

  try {
    const [companies, plans, paymentMethods] = await Promise.all([
      listCompaniesWithSubscriptions(null, { inspectDbs: true }),
      listPlans(false),
      listPaymentMethods(false),
    ]);

    return {
      companies,
      plans,
      paymentMethods,
      canCreate,
      canUpdate,
      canDelete,
      pgError: null,
    };
  } catch (err) {
    return {
      companies: [],
      plans: [],
      paymentMethods: [],
      canCreate,
      canUpdate,
      canDelete,
      pgError: formatPgError(err),
    };
  }
};

export const actions: Actions = {
  saveCompany: async ({ request, locals }) => {
    const formData = await request.formData();
    const id = (formData.get('id') as string)?.trim() || null;
    const guard = assertSuperAdminAction(locals, 'saas_companies', id ? 'update' : 'create');
    if (!guard.ok) return guard.response;

    const code = (formData.get('code') as string)?.trim().toLowerCase() || '';
    const name = (formData.get('name') as string)?.trim() || '';
    const business_name = (formData.get('business_name') as string)?.trim() || null;
    const rif = (formData.get('rif') as string)?.trim() || null;
    const email = (formData.get('email') as string)?.trim() || null;
    const phone = (formData.get('phone') as string)?.trim() || null;
    const address = (formData.get('address') as string)?.trim() || null;
    const primary_color = (formData.get('primary_color') as string)?.trim() || '#3b82f6';
    const app_title = (formData.get('app_title') as string)?.trim() || null;
    const footer_text = (formData.get('footer_text') as string)?.trim() || null;
    const status = ((formData.get('status') as string)?.trim() || 'active') as CompanyStatus;
    const is_platform_owner = formData.get('is_platform_owner') === 'true';
    const db_name = (formData.get('db_name') as string)?.trim() || null;
    const app_domain = (formData.get('app_domain') as string)?.trim() || null;
    const agent_url = (formData.get('agent_url') as string)?.trim() || null;
    const agent_token = (formData.get('agent_token') as string)?.trim() || null;
    const auto_provision = formData.get('auto_provision') === 'true';
    const initial_admin_email = (formData.get('initial_admin_email') as string)?.trim() || '';
    const initial_admin_password = (formData.get('initial_admin_password') as string) || '';
    const initial_admin_name = (formData.get('initial_admin_name') as string)?.trim() || null;
    const initial_admin_profit_user = (formData.get('initial_admin_profit_user') as string)?.trim() || null;
    const plan_id = (formData.get('plan_id') as string)?.trim() || null;
    const billing_cycle = ((formData.get('billing_cycle') as string)?.trim() || 'monthly') as BillingCycle;
    const ends_at = (formData.get('ends_at') as string)?.trim() || null;

    if (!code || !/^[a-z0-9_-]{2,50}$/.test(code)) {
      return fail(400, {
        error: 'El código de empresa debe tener entre 2 y 50 caracteres alfanuméricos, guion o guion bajo.',
      });
    }
    if (!name) {
      return fail(400, { error: 'El nombre comercial de la empresa es obligatorio.' });
    }

    let logo_url = (formData.get('logo_url_current') as string)?.trim() || null;
    const logoFile = formData.get('logo_file');

    try {
      if (logoFile instanceof File && logoFile.size > 0) {
        logo_url = await saveLocalUpload(logoFile, 'logos');
      }

      if (id) {
        await updateCompany(id, {
          id,
          code,
          name,
          business_name,
          rif,
          email,
          phone,
          address,
          logo_url,
          primary_color,
          app_title,
          footer_text,
          status,
          is_platform_owner,
          db_name,
          app_domain,
          agent_url,
          agent_token,
        });
      } else {
        const created = await createCompany({
          code,
          name,
          business_name,
          rif,
          email,
          phone,
          address,
          logo_url,
          primary_color,
          app_title,
          footer_text,
          status,
          is_platform_owner,
          db_name,
          app_domain,
          agent_url,
          agent_token,
          plan_id,
          billing_cycle,
          ends_at,
        });

        if (auto_provision) {
          await provisionClientDatabase(
            created,
            initial_admin_email && initial_admin_password
              ? {
                  email: initial_admin_email,
                  password: initial_admin_password,
                  fullName: initial_admin_name,
                  profitUser: initial_admin_profit_user,
                }
              : null
          );
        }
      }

      return {
        success: true,
        message: id
          ? 'Empresa actualizada correctamente.'
          : auto_provision
            ? 'Empresa creada y base de datos dedicada aprovisionada.'
            : 'Empresa creada correctamente.',
      };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  provisionDatabase: async ({ request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const companyId = (formData.get('company_id') as string)?.trim();
    if (!companyId) return fail(400, { error: 'Empresa inválida.' });

    try {
      const company = await getCompanyById(companyId);
      if (!company) return fail(404, { error: 'Empresa no encontrada.' });

      const { dbName } = await provisionClientDatabase(company);
      return {
        success: true,
        message: `Base de datos "${dbName}" aprovisionada y sincronizada correctamente.`,
      };
    } catch (err) {
      return fail(500, { error: formatPgError(err).message });
    }
  },

  createClientAdmin: async ({ request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const companyId = (formData.get('company_id') as string)?.trim();
    const email = (formData.get('email') as string)?.trim().toLowerCase() || '';
    const password = (formData.get('password') as string) || '';
    const fullName = (formData.get('full_name') as string)?.trim() || 'Administrador';
    const profitUser = (formData.get('profit_user') as string)?.trim() || 'PROFIT';

    if (!companyId || !email || password.length < 6) {
      return fail(400, {
        error: 'Ingresa correo válido y una contraseña de al menos 6 caracteres.',
      });
    }

    try {
      const company = await getCompanyById(companyId);
      if (!company) return fail(404, { error: 'Empresa no encontrada.' });
      if (!company.db_name) {
        return fail(400, { error: 'Aprovisiona primero la base de datos de esta empresa.' });
      }

      await upsertClientAdminUser(
        company.db_name,
        { email, password, fullName, profitUser },
        company.db_host,
        company.db_port
      );

      return {
        success: true,
        message: `Administrador "${email}" guardado en la base de datos ${company.db_name}.`,
      };
    } catch (err) {
      return fail(500, { error: formatPgError(err).message });
    }
  },

  toggleCompanyStatus: async ({ request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const companyId = (formData.get('company_id') as string)?.trim();
    const nextStatus = (formData.get('status') as string)?.trim() as CompanyStatus;

    if (!companyId || !['active', 'trial', 'suspended', 'cancelled'].includes(nextStatus)) {
      return fail(400, { error: 'Datos inválidos para actualizar el estado.' });
    }

    try {
      await setCompanyStatus(companyId, nextStatus);
      return {
        success: true,
        message: nextStatus === 'suspended' ? 'Empresa suspendida.' : 'Empresa reactivada.',
      };
    } catch (err) {
      return fail(500, { error: formatPgError(err).message });
    }
  },

  assignSubscription: async ({ request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const company_id = (formData.get('company_id') as string)?.trim();
    const plan_id = (formData.get('plan_id') as string)?.trim();
    const billing_cycle = ((formData.get('billing_cycle') as string)?.trim() || 'monthly') as BillingCycle;
    const status = ((formData.get('status') as string)?.trim() || 'active') as SubscriptionStatus;
    const starts_at = (formData.get('starts_at') as string)?.trim() || new Date().toISOString().slice(0, 10);
    const ends_at = (formData.get('ends_at') as string)?.trim();
    const grace_days = Math.max(0, Number(formData.get('grace_days') ?? 5));
    const auto_block = formData.get('auto_block') === 'true';
    const customPriceRaw = (formData.get('custom_price') as string)?.trim();
    const custom_price = customPriceRaw ? Number(customPriceRaw) : null;
    const notes = (formData.get('notes') as string)?.trim() || null;

    if (!company_id || !plan_id || !ends_at) {
      return fail(400, { error: 'Empresa, plan y fecha de vencimiento son obligatorios.' });
    }

    try {
      await upsertCompanySubscription({
        company_id,
        plan_id,
        billing_cycle,
        status,
        starts_at: new Date(`${starts_at}T00:00:00.000Z`).toISOString(),
        ends_at: new Date(`${ends_at}T23:59:59.000Z`).toISOString(),
        grace_days,
        auto_block,
        custom_price: custom_price !== null && !Number.isNaN(custom_price) ? custom_price : null,
        notes,
      });
      return { success: true, message: 'Suscripción asignada y actualizada.' };
    } catch (err) {
      return fail(500, { error: formatPgError(err).message });
    }
  },

  savePlan: async ({ request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const id = (formData.get('id') as string)?.trim() || null;
    const code = (formData.get('code') as string)?.trim().toLowerCase() || '';
    const name = (formData.get('name') as string)?.trim() || '';
    const description = (formData.get('description') as string)?.trim() || null;
    const price_monthly = Math.max(0, Number(formData.get('price_monthly') ?? 0));
    const price_yearly = Math.max(0, Number(formData.get('price_yearly') ?? 0));
    const currency = ((formData.get('currency') as string)?.trim() || 'USD').toUpperCase();
    const max_branches = Math.max(0, Math.trunc(Number(formData.get('max_branches') ?? 1)));
    const max_users = Math.max(0, Math.trunc(Number(formData.get('max_users') ?? 5)));
    const grace_days = Math.max(0, Math.trunc(Number(formData.get('grace_days') ?? 5)));
    const sort_order = Math.trunc(Number(formData.get('sort_order') ?? 0));
    const is_active = formData.get('is_active') !== 'false';
    const rawFeatures = (formData.get('features') as string) || '';
    const features = rawFeatures
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);

    if (!code || !name) {
      return fail(400, { error: 'El código y nombre del plan son obligatorios.' });
    }

    try {
      await upsertPlan({
        id,
        code,
        name,
        description,
        price_monthly,
        price_yearly,
        currency,
        max_branches,
        max_users,
        grace_days,
        features,
        is_active,
        sort_order,
      });
      return { success: true, message: id ? 'Plan actualizado.' : 'Plan creado.' };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  togglePlan: async ({ request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const id = (formData.get('id') as string)?.trim();
    const is_active = formData.get('is_active') === 'true';

    if (!id) return fail(400, { error: 'Plan inválido.' });

    try {
      await togglePlanActive(id, is_active);
      return { success: true, message: is_active ? 'Plan activado.' : 'Plan desactivado.' };
    } catch (err) {
      return fail(500, { error: formatPgError(err).message });
    }
  },

  savePaymentMethod: async ({ request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const id = (formData.get('id') as string)?.trim() || null;
    const code = (formData.get('code') as string)?.trim().toLowerCase() || '';
    const label = (formData.get('label') as string)?.trim() || '';
    const currency = ((formData.get('currency') as string)?.trim() || 'USD').toUpperCase();
    const sort_order = Math.trunc(Number(formData.get('sort_order') ?? 0));
    const is_active = formData.get('is_active') !== 'false';

    const details: Record<string, string> = {};
    const fields = ['bank', 'holder', 'rif', 'phone', 'account_number', 'email', 'pay_id', 'network', 'instructions'];
    for (const key of fields) {
      const v = (formData.get(`detail_${key}`) as string)?.trim();
      if (v) details[key] = v;
    }

    if (!code || !label) {
      return fail(400, { error: 'Código y nombre visible del método de pago son obligatorios.' });
    }

    try {
      await upsertPaymentMethod({
        id,
        code,
        label,
        currency,
        details,
        is_active,
        sort_order,
      });
      return { success: true, message: id ? 'Método de pago actualizado.' : 'Método de pago creado.' };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  deletePaymentMethod: async ({ request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'delete');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const id = (formData.get('id') as string)?.trim();
    if (!id) return fail(400, { error: 'Método de pago inválido.' });

    try {
      await deletePaymentMethod(id);
      return { success: true, message: 'Método de pago eliminado.' };
    } catch (err) {
      return fail(500, { error: formatPgError(err).message });
    }
  },

  syncAllSchemas: async ({ locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'update');
    if (!guard.ok) return guard.response;
    try {
      const result = await syncAllClientDatabasesSchema();
      if (result.failed.length > 0) {
        const detail = result.failed.map((f) => `${f.name}: ${f.error}`).join('; ');
        return fail(500, {
          error: `Sincronizadas ${result.synced}/${result.total}. Fallaron: ${detail}`,
        });
      }
      return {
        success: true,
        message: `Esquema sincronizado en ${result.synced}/${result.total} empresa(s).`,
      };
    } catch (err) {
      return fail(500, { error: formatPgError(err).message });
    }
  },

  deleteCompany: async ({ request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_companies', 'delete');
    if (!guard.ok) return guard.response;
    const formData = await request.formData();
    const companyId = (formData.get('company_id') as string)?.trim() || '';
    const adminPassword = (formData.get('admin_password') as string) ?? '';

    if (!companyId || !adminPassword) {
      return fail(400, {
        error: 'Debes indicar la empresa y tu contraseña actual para confirmar.',
      });
    }

    try {
      const validPass = await verifyCurrentUserPassword(guard.profile.id, adminPassword);
      if (!validPass) {
        return fail(403, { error: 'Contraseña actual incorrecta.' });
      }

      const company = await getCompanyById(companyId);
      if (!company) {
        return fail(404, { error: 'Empresa no encontrada.' });
      }
      if (company.is_platform_owner) {
        return fail(400, { error: 'No se puede eliminar la empresa propietaria de la plataforma.' });
      }

      let droppedDbName: string | null = null;
      if (company.db_name?.trim()) {
        const sharedRes = await querySaasDb(
          `SELECT COUNT(*)::int AS total
           FROM companies
           WHERE id <> $1 AND LOWER(db_name) = LOWER($2)`,
          [company.id, company.db_name.trim()]
        );
        if (Number(sharedRes.rows[0]?.total ?? 0) === 0) {
          const dropRes = await dropClientDatabase(company.db_name);
          if (dropRes.dropped) {
            droppedDbName = dropRes.dbName;
          }
        }
      }

      await deleteCompanyRecord(company.id);

      return {
        success: true,
        message: droppedDbName
          ? `Empresa "${company.name}" y su base de datos "${droppedDbName}" eliminadas permanentemente.`
          : `Empresa "${company.name}" eliminada correctamente.`,
      };
    } catch (err) {
      return fail(500, { error: formatPgError(err).message });
    }
  },
};
