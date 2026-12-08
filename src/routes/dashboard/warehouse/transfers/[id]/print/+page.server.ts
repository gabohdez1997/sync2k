import { protectLoad } from '$lib/server/permissions';
import { hasPermission } from '$lib/server/auth';
import { getSupabaseAdmin } from '$lib/server/supabase';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = protectLoad('inv_transfers', async ({ params, locals, fetch }) => {
	const { id } = params;
	const profile = (locals as any).profile;

	if (!id) {
		throw error(400, 'Falta el identificador del traslado entre sedes.');
	}

	const supabaseAdmin = getSupabaseAdmin(fetch);

	const { data: transfer, error: tErr } = await supabaseAdmin
		.from('stock_transfers')
		.select(
			`
			*,
			source_branch:branches!stock_transfers_source_branch_id_fkey(*),
			target_branch:branches!stock_transfers_target_branch_id_fkey(*),
			items:stock_transfer_items(*)
		`
		)
		.eq('id', id)
		.single();

	if (tErr || !transfer) {
		throw error(404, tErr?.message || `No se encontró el traslado ${id}.`);
	}

	const canSeeOthers = hasPermission(profile, 'inv_transfers', 'others');
	if (!canSeeOthers) {
		const userCodes = [
			String(profile?.profit_user || '').trim().toUpperCase(),
			String(profile?.email || '').trim().toUpperCase()
		].filter(Boolean);
		const creator = String(transfer.created_by || '').trim().toUpperCase();
		if (userCodes.length === 0 || !userCodes.includes(creator)) {
			throw error(403, 'No tienes permiso para imprimir traslados de otros usuarios.');
		}
	}

	let settings: any = {};
	let createdByName = '';
	let acceptedByName = '';

	try {
		const [{ data: sysSettings }, { data: profilesData }] = await Promise.all([
			supabaseAdmin.from('system_settings').select('*').single(),
			supabaseAdmin.from('profiles').select('profit_user, email, full_name')
		]);

		if (sysSettings) settings = sysSettings;

		if (Array.isArray(profilesData)) {
			const usersMap = new Map<string, string>();
			for (const p of profilesData) {
				const fullName = String(p?.full_name || '').trim();
				if (!fullName) continue;
				if (p?.profit_user) {
					usersMap.set(String(p.profit_user).trim().toUpperCase(), fullName);
				}
				if (p?.email) {
					usersMap.set(String(p.email).trim().toUpperCase(), fullName);
				}
			}
			const createdKey = String(transfer.created_by || '').trim().toUpperCase();
			const acceptedKey = String(transfer.accepted_by || '').trim().toUpperCase();
			if (createdKey && usersMap.has(createdKey)) createdByName = usersMap.get(createdKey) || '';
			if (acceptedKey && usersMap.has(acceptedKey)) acceptedByName = usersMap.get(acceptedKey) || '';
		}
	} catch (err) {
		console.warn('[PRINT-BRANCH-TRANSFER] Warning loading settings/profiles:', err);
	}

	transfer.created_by_name = createdByName;
	transfer.accepted_by_name = acceptedByName;

	const branch = transfer.source_branch || transfer.target_branch || {};

	return {
		transfer,
		branch,
		settings: settings || {},
		title: `Traslado entre Sedes ${transfer.transfer_number || ''}`.trim()
	};
});
