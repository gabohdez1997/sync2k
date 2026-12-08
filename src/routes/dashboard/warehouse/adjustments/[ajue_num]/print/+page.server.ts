import { protectLoad } from '$lib/server/permissions';
import { AgentClient } from '$lib/server/agent';
import { hasPermission } from '$lib/server/auth';
import { getSupabaseAdmin } from '$lib/server/supabase';
import { getBranchById } from '$lib/server/branches';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = protectLoad('inv_adjustments', async ({ params, url, locals, fetch }) => {
	const { ajue_num } = params;
	const branchId = url.searchParams.get('branch_id');
	const profile = (locals as any).profile;

	if (!ajue_num) {
		throw error(400, 'Falta el número del ajuste de inventario.');
	}

	const allowedBranches = (profile?.allowed_branches || []).filter((b: any) => b?.agent_url);
	const fallbackBranchId =
		branchId ||
		(profile?.branch_id && allowedBranches.some((b: any) => b.id === profile.branch_id)
			? profile.branch_id
			: allowedBranches[0]?.id) ||
		null;

	const branch = await getBranchById(fallbackBranchId, allowedBranches, fetch);
	if (!branch || !branch.agent_url) {
		throw error(404, 'No se encontró la configuración de la sucursal o su agente.');
	}

	const agentClient = new AgentClient(
		{
			slug: branch.id,
			agent_url: branch.agent_url,
			agent_api_key: branch.agent_token
		},
		profile,
		fetch
	);

	const res = (await agentClient.request<any>(
		`/ajustes/${encodeURIComponent(ajue_num)}?sede=${encodeURIComponent(branch.id)}`
	)) as any;

	if (!res?.success || !res?.data) {
		throw error(404, res?.message || `No se encontró el ajuste ${ajue_num}.`);
	}

	const adjustment = res.data;
	const canSeeOthers = hasPermission(profile, 'inv_adjustments', 'others');
	if (!canSeeOthers) {
		const userCode = String(profile?.profit_user || '').trim().toUpperCase();
		const docUser = String(adjustment?.co_us_in || '').trim().toUpperCase();
		if (!userCode || docUser !== userCode) {
			throw error(403, 'No tienes permiso para imprimir ajustes de otros usuarios.');
		}
	}

	let settings: any = {};
	let userInName = '';
	let userMoName = '';

	try {
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const [{ data: sysSettings }, { data: profilesData }] = await Promise.all([
			supabaseAdmin.from('system_settings').select('*').single(),
			supabaseAdmin.from('profiles').select('profit_user, full_name')
		]);

		if (sysSettings) settings = sysSettings;

		if (Array.isArray(profilesData)) {
			const usersMap = new Map<string, string>();
			for (const p of profilesData) {
				if (p?.profit_user && p?.full_name) {
					usersMap.set(String(p.profit_user).trim().toUpperCase(), String(p.full_name).trim());
				}
			}
			const inCode = String(adjustment?.co_us_in || '').trim().toUpperCase();
			const moCode = String(adjustment?.co_us_mo || '').trim().toUpperCase();
			if (inCode && usersMap.has(inCode)) userInName = usersMap.get(inCode) || '';
			if (moCode && usersMap.has(moCode)) userMoName = usersMap.get(moCode) || '';
		}
	} catch (err) {
		console.warn('[PRINT-ADJUSTMENT] Warning loading settings/profiles:', err);
	}

	adjustment.user_in_name = userInName;
	adjustment.user_mo_name = userMoName;

	return {
		adjustment,
		branch,
		settings: settings || {},
		title: `Ajuste de Inventario ${adjustment.ajue_num}`
	};
});
