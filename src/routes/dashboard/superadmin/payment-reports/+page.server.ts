import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import {
  approvePaymentReport,
  formatPgError,
  listPaymentReports,
  rejectPaymentReport,
} from '$lib/server/saas';
import {
  assertSuperAdminAction,
  assertSuperAdminLoad,
} from '$lib/server/superadmin-guard';

export const load: PageServerLoad = async ({ locals }) => {
  assertSuperAdminLoad(locals, 'saas_payments', 'read');

  try {
    const reports = await listPaymentReports({ status: 'all' });
    return {
      reports,
      pgError: null,
    };
  } catch (err) {
    return {
      reports: [],
      pgError: formatPgError(err),
    };
  }
};

export const actions: Actions = {
  approveReport: async ({ request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_payments', 'update');
    if (!guard.ok) return guard.response;

    const formData = await request.formData();
    const reportId = (formData.get('report_id') as string)?.trim();

    if (!reportId) {
      return fail(400, { error: 'ID de reporte inválido.' });
    }

    try {
      const result = await approvePaymentReport(reportId, {
        userId: guard.profile.id,
        email: guard.profile.email,
      });

      const formattedDate = new Date(result.newEndsAt).toLocaleDateString('es-VE', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });

      return {
        success: true,
        message: `Pago aprobado y suscripción extendida hasta el ${formattedDate}.`,
      };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },

  rejectReport: async ({ request, locals }) => {
    const guard = assertSuperAdminAction(locals, 'saas_payments', 'update');
    if (!guard.ok) return guard.response;

    const formData = await request.formData();
    const reportId = (formData.get('report_id') as string)?.trim();
    const reason = (formData.get('rejection_reason') as string)?.trim() || '';

    if (!reportId) {
      return fail(400, { error: 'ID de reporte inválido.' });
    }
    if (!reason) {
      return fail(400, { error: 'Debes indicar el motivo del rechazo.' });
    }

    try {
      await rejectPaymentReport(
        reportId,
        {
          userId: guard.profile.id,
          email: guard.profile.email,
        },
        reason
      );

      return {
        success: true,
        message: 'Reporte de pago rechazado.',
      };
    } catch (err) {
      return fail(400, { error: formatPgError(err).message });
    }
  },
};
