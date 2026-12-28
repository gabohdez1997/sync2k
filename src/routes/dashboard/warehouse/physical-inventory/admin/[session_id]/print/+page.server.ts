import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { protectLoad } from '$lib/server/permissions';
import { getSupabaseAdmin } from '$lib/server/supabase';
import { getBranchById } from '$lib/server/branches';
import {
	loadSessionReconciliation,
	filterReconciliationArticles
} from '$lib/server/physical-inventory';

export const load: PageServerLoad = protectLoad('inv_physical_admin', async ({ params, url, locals, fetch }) => {
	const { session_id } = params;
	const profile = (locals as any).profile;
	const reportMode = (url.searchParams.get('report') || 'full').trim();
	const filterMode = (url.searchParams.get('filter') || 'all').trim();
	const search = (url.searchParams.get('search') || '').trim();
	const linea = (url.searchParams.get('linea') || '').trim();
	const sublinea = (url.searchParams.get('sublinea') || '').trim();
	const categoria = (url.searchParams.get('categoria') || '').trim();
	const ubicacion = (url.searchParams.get('ubicacion') || '').trim();
	const groupId = (url.searchParams.get('group_id') || '').trim();

	if (!session_id) {
		throw error(400, 'ID de jornada requerido.');
	}

	const supabaseAdmin = getSupabaseAdmin(fetch);
	const { data: session, error: sessErr } = await supabaseAdmin
		.from('inventory_sessions')
		.select('*')
		.eq('id', session_id)
		.single();

	if (sessErr || !session) {
		throw error(404, 'Jornada de inventario no encontrada.');
	}

	const allowedBranches = (profile?.allowed_branches || []).filter((b: any) => b?.agent_url);
	const branch = await getBranchById(session.branch_id, allowedBranches, fetch);

	let settings: any = {};
	try {
		const { data: sysSettings } = await supabaseAdmin.from('system_settings').select('*').single();
		if (sysSettings) settings = sysSettings;
	} catch {}

	const { sites, report } = await loadSessionReconciliation(supabaseAdmin, session_id, false);
	const siteCodeById = new Map<string, string>();
	for (const s of sites || []) {
		const code = String((s as any)?.code || '').trim().toUpperCase();
		if (code) siteCodeById.set((s as any).id, code);
	}
	const rows = filterReconciliationArticles(report.articles, filterMode, reportMode, search, {
		linea,
		sublinea,
		categoria,
		ubicacion,
		groupId,
		siteCodeById
	});

	return {
		session,
		branch,
		settings,
		sites,
		summary: report.summary,
		rows,
		reportMode,
		filterMode,
		search,
		title: `Reporte Toma Física — ${session.name}`
	};
});

