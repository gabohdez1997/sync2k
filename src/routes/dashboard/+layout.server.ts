// src/routes/dashboard/+layout.server.ts
import type { LayoutServerLoad } from './$types';
import { isExplicitSuperAdmin } from '$lib/server/auth';
import { getPendingReportsCount, getSubscriptionBannerForProfile } from '$lib/server/saas';
import { canAccessSuperAdmin } from '$lib/server/superadmin-guard';

export const load: LayoutServerLoad = async ({ fetch, locals }) => {
	let tasaBcv: number | null = null;
	try {
		const res = await fetch('/api/agent/tasa');
		if (res.ok) {
			const data = await res.json();
			if (data.success && data.tasa) {
				tasaBcv = Number(data.tasa);
			}
		}
	} catch {
		// Fallback silencioso: el cliente consultará /api/agent/tasa de forma reactiva
	}

	const isPlatformOwner = Boolean(locals.tenant?.isPlatformOwner);
	const isSuperAdmin = isPlatformOwner && isExplicitSuperAdmin(locals.profile);
	const canViewPayments = canAccessSuperAdmin(locals, 'saas_payments', 'read');

	const [subscriptionBanner, pendingPaymentReportsCount] = await Promise.all([
		locals.subscription
			? Promise.resolve(locals.subscription)
			: getSubscriptionBannerForProfile(locals.profile).catch(() => null),
		canViewPayments ? getPendingReportsCount().catch(() => 0) : Promise.resolve(0),
	]);

	return {
		tasaBcv,
		subscriptionBanner,
		isPlatformOwner,
		isSuperAdmin,
		pendingPaymentReportsCount,
	};
};
