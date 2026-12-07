import type { PageServerLoad } from './$types';
import { formatPgError, getDashboardMetrics } from '$lib/server/saas';
import { assertSuperAdminLoad } from '$lib/server/superadmin-guard';

export const load: PageServerLoad = async ({ locals }) => {
  assertSuperAdminLoad(locals, 'saas_dashboard', 'read');

  try {
    const metrics = await getDashboardMetrics();
    return {
      metrics,
      pgError: null,
    };
  } catch (err) {
    return {
      metrics: {
        totalCompanies: 0,
        activeCompanies: 0,
        warningCompanies: 0,
        blockedCompanies: 0,
        pendingReportsCount: 0,
        approvedTotalUsd: 0,
        attentionCompanies: [],
        recentPendingReports: [],
      },
      pgError: formatPgError(err),
    };
  }
};
