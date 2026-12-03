import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { hasPermission, protectAction, protectLoad } from '$lib/server/permissions';
import {
  createPaymentReport,
  formatPgError,
  getCompanyById,
  listPaymentMethods,
  listPaymentReports,
  listPlans,
  resolveUserCompanyId,
  type BillingCycle,
} from '$lib/server/saas';
import { saveLocalUpload } from '$lib/server/storage';

export const load: PageServerLoad = protectLoad('saas_subscription', async ({ locals }) => {
  const profile = locals.profile!;
  const canCreateReport = hasPermission(profile, 'saas_subscription', 'create');

  try {
    const companyId = await resolveUserCompanyId(profile);
    if (!companyId) {
      return {
        company: null,
        plans: [],
        paymentMethods: [],
        reports: [],
        canCreateReport,
        pgError: {
          message: 'No hay ninguna empresa configurada en PostgreSQL local.',
          dbOffline: false,
          migrationMissing: false,
        },
      };
    }

    const [company, plans, paymentMethods, reports] = await Promise.all([
      getCompanyById(companyId),
      listPlans(true),
      listPaymentMethods(true),
      listPaymentReports({ companyId }),
    ]);

    return {
      company,
      plans,
      paymentMethods,
      reports,
      canCreateReport,
      pgError: null,
    };
  } catch (err) {
    return {
      company: null,
      plans: [],
      paymentMethods: [],
      reports: [],
      canCreateReport,
      pgError: formatPgError(err),
    };
  }
});

export const actions: Actions = {
  reportPayment: protectAction(
    'saas_subscription',
    async ({ request, locals }) => {
      const profile = locals.profile!;
      const formData = await request.formData();

      const plan_id = (formData.get('plan_id') as string)?.trim() || null;
      const billing_cycle = ((formData.get('billing_cycle') as string)?.trim() || 'monthly') as BillingCycle;
      const payment_method_id = (formData.get('payment_method_id') as string)?.trim() || null;
      const payment_method = (formData.get('payment_method') as string)?.trim() || '';
      const currency = ((formData.get('currency') as string)?.trim() || 'USD').toUpperCase();
      const amount = Number(formData.get('amount') ?? 0);
      const exchangeRateRaw = (formData.get('exchange_rate') as string)?.trim();
      const exchange_rate = exchangeRateRaw ? Number(exchangeRateRaw) : null;
      const reference_number = (formData.get('reference_number') as string)?.trim() || '';
      const payment_date =
        (formData.get('payment_date') as string)?.trim() || new Date().toISOString().slice(0, 10);
      const months_credited = Math.max(
        1,
        Math.min(36, Math.trunc(Number(formData.get('months_credited') ?? (billing_cycle === 'yearly' ? 12 : 1))))
      );
      const notes = (formData.get('notes') as string)?.trim() || null;
      const receiptFile = formData.get('receipt_file');

      if (!payment_method) {
        return fail(400, { error: 'Selecciona el método de pago.' });
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        return fail(400, { error: 'El monto del pago debe ser mayor a cero.' });
      }
      if (!reference_number || reference_number.length < 3) {
        return fail(400, { error: 'Ingresa el número de referencia o comprobante (mínimo 3 caracteres).' });
      }

      let amount_usd: number | null = amount;
      if (currency === 'VES') {
        if (exchange_rate && Number.isFinite(exchange_rate) && exchange_rate > 0) {
          amount_usd = Number((amount / exchange_rate).toFixed(2));
        } else {
          amount_usd = null;
        }
      }

      try {
        const companyId = await resolveUserCompanyId(profile);
        if (!companyId) {
          return fail(400, { error: 'Tu usuario no tiene una empresa asignada.' });
        }

        const company = await getCompanyById(companyId);
        let receipt_url: string | null = null;
        if (receiptFile instanceof File && receiptFile.size > 0) {
          receipt_url = await saveLocalUpload(receiptFile, 'receipts');
        }

        await createPaymentReport({
          company_id: companyId,
          subscription_id: company?.subscription?.id ?? null,
          plan_id: plan_id || company?.subscription?.plan_id || null,
          billing_cycle,
          reported_by_user_id: profile.id,
          reported_by_email: profile.email,
          reported_by_name: profile.full_name,
          payment_method,
          payment_method_id,
          currency,
          amount,
          exchange_rate: exchange_rate && exchange_rate > 0 ? exchange_rate : null,
          amount_usd,
          reference_number,
          payment_date,
          receipt_url,
          notes,
          months_credited,
        });

        return {
          success: true,
          message: 'Reporte de pago enviado. Queda pendiente de validación y aprobación.',
        };
      } catch (err) {
        return fail(400, { error: formatPgError(err).message });
      }
    },
    'create'
  ),
};
