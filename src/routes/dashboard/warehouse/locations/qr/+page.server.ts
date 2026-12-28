import { protectLoad } from '$lib/server/permissions';
import { AgentClient, getAgentError } from '$lib/server/agent';
import { getBranchById } from '$lib/server/branches';
import { supabaseAdmin } from '$lib/server/supabase';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = protectLoad('sec_articles', async ({ url, locals, fetch }) => {
	const profile = (locals as any).profile;
	if (!profile) throw new Error('Perfil no cargado.');

	const allowedBranches = profile.allowed_branches || [];
	const urlBranchId = url.searchParams.get('branch_id');
	const branch = await getBranchById(urlBranchId, allowedBranches, fetch);

	let companyName = branch?.business_name || branch?.name || 'GalpeApp';
	let companyLogo = branch?.logo_url || '';
	try {
		const { data: sysSettings } = await supabaseAdmin.from('system_settings').select('*').single();
		if (sysSettings) {
			if (!companyLogo && sysSettings.app_logo_url) companyLogo = sysSettings.app_logo_url;
			if (companyName === 'GalpeApp' && sysSettings.app_name) companyName = sysSettings.app_name;
		}
	} catch {}

	if (!branch || !branch.agent_url) {
		return {
			locations: [],
			branchName: branch?.name || 'Sin Sucursal',
			companyName,
			companyLogo,
			error: 'Sucursal no configurada o sin agente activo.'
		};
	}

	const codesParam = (url.searchParams.get('codes') || '').trim();
	const selectedSet = new Set(
		codesParam
			.split(',')
			.map((c) => c.trim().toUpperCase())
			.filter(Boolean)
	);

	try {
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
			`/ubicaciones?sede_id=${encodeURIComponent(branch.id)}`
		)) as any;
		const agentErr = getAgentError(res);
		const rawList = res?.data || res?.items || (Array.isArray(res) ? res : []);
		const normalized = (Array.isArray(rawList) ? rawList : [])
			.map((u: any) => ({
				co_ubicacion: String(u?.co_ubicacion || u?.id || '').trim(),
				des_ubicacion: String(u?.des_ubicacion || u?.descripcion || u?.co_ubicacion || '').trim()
			}))
			.filter((u: any) => u.co_ubicacion)
			.sort((a: any, b: any) => a.co_ubicacion.localeCompare(b.co_ubicacion, undefined, { numeric: true, sensitivity: 'base' }));

		const locations =
			selectedSet.size > 0
				? normalized.filter((u: any) => selectedSet.has(u.co_ubicacion.toUpperCase()))
				: normalized;

		return {
			locations,
			branchName: branch.name || branch.id,
			companyName,
			companyLogo,
			error: agentErr || null
		};
	} catch (e: any) {
		return {
			locations: [],
			branchName: branch.name || branch.id,
			companyName,
			companyLogo,
			error: e?.message || 'No se pudieron consultar las ubicaciones.'
		};
	}
});
