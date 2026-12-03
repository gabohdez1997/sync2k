// src/routes/dashboard/+layout.server.ts
import type { LayoutServerLoad } from './$types';
import { getSubscriptionBannerForProfile } from '$lib/server/saas';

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

	const subscriptionBanner =
		locals.subscription ?? (await getSubscriptionBannerForProfile(locals.profile).catch(() => null));

	return {
		tasaBcv,
		subscriptionBanner
	};
};
