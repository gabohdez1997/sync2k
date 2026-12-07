import type { PageServerLoad } from './$types';
import { protectLoad } from '$lib/server/permissions';
import { supabaseAdmin } from '$lib/server/supabase';
import { hasPermission } from '$lib/server/auth';
import { checkAgentHealth } from '$lib/server/agent';

export const load: PageServerLoad = protectLoad('inv_transfers', async ({ url, locals, fetch }) => {
	const profile = (locals as any).profile;

	const canCreate = hasPermission(profile, 'inv_transfers', 'create');
	const canEdit = hasPermission(profile, 'inv_transfers', 'edit');
	const canVoid = hasPermission(profile, 'inv_transfers', 'delete');
	const canSeeOthers = hasPermission(profile, 'inv_transfers', 'others');

	// Cargar sedes activas
	const { data: dbBranches, error: bErr } = await supabaseAdmin
		.from('branches')
		.select('*')
		.eq('active', true)
		.order('name');

	if (bErr) {
		console.error('[TRASLADOS] Error al cargar sucursales:', bErr);
	}

	const branches = dbBranches || [];

	// Preseleccionar una sede por defecto (preferir la sede asignada al usuario o la primera disponible)
	let defaultBranchId = 'all';
	if (profile?.branch_id && branches.some((b: any) => b.id === profile.branch_id)) {
		defaultBranchId = profile.branch_id;
	} else if (branches.length > 0) {
		defaultBranchId = branches[0].id;
	}

	const selectedBranchId = url.searchParams.get('branch_id') || defaultBranchId;

	// Cargar traslados desde Supabase / PG
	let query = supabaseAdmin
		.from('stock_transfers')
		.select(`
			*,
			source_branch:branches!stock_transfers_source_branch_id_fkey(id, name),
			target_branch:branches!stock_transfers_target_branch_id_fkey(id, name),
			items:stock_transfer_items(*)
		`)
		.order('created_at', { ascending: false });

	if (selectedBranchId && selectedBranchId !== 'all') {
		query = query.or(`source_branch_id.eq.${selectedBranchId},target_branch_id.eq.${selectedBranchId}`);
	}

	if (!canSeeOthers) {
		const userCodes = [profile?.profit_user?.trim(), profile?.email?.trim()].filter(Boolean);
		if (userCodes.length > 0) {
			query = query.in('created_by', userCodes);
		} else {
			return {
				title: 'Traslados entre Sedes',
				branches,
				selectedBranchId,
				transfers: [],
				canCreate,
				canEdit,
				canVoid,
				canSeeOthers,
				userBranchId: profile?.branch_id || null
			};
		}
	}

	const { data: transfers, error: tErr } = await query;

	if (tErr) {
		console.error('[TRASLADOS] Error al cargar traslados:', tErr);
	}

	const targetBranchForCheck =
		(selectedBranchId !== 'all' ? branches.find((b: any) => b.id === selectedBranchId) : null) ||
		branches.find((b: any) => b.agent_url) ||
		null;
	const agentWarning = branches.length > 0 ? await checkAgentHealth(targetBranchForCheck, profile, fetch) : null;

	return {
		title: 'Traslados entre Sedes',
		branches,
		selectedBranchId,
		transfers: transfers || [],
		error: bErr?.message || tErr?.message || null,
		agentWarning,
		canCreate,
		canEdit,
		canVoid,
		canSeeOthers,
		userBranchId: profile?.branch_id || null
	};
});
