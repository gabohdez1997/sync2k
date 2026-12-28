import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { protectLoad, protectAction, hasPermission } from '$lib/server/permissions';
import { AgentClient, getAgentError, checkAgentHealth } from '$lib/server/agent';
import { getSupabaseAdmin } from '$lib/server/supabase';
import { getBranchById, getActiveBranches, normalizeAllowDecimalsUnits } from '$lib/server/branches';
import { logAction } from '$lib/server/audit';
import { fetchAllRows } from '$lib/server/physical-inventory';

function getActiveRoundNumber(sessionStatus: string): 1 | 2 | 3 | null {
	switch (sessionStatus) {
		case 'ronda_1':
			return 1;
		case 'ronda_2':
			return 2;
		case 'ronda_3':
			return 3;
		default:
			return null;
	}
}

export const load: PageServerLoad = protectLoad('inv_physical_count', async ({ url, locals, fetch }) => {
	const profile = (locals as any).profile;
	const supabaseAdmin = getSupabaseAdmin(fetch);

	const allowedBranchIds: string[] = Array.isArray(profile?.allowed_branches)
		? profile.allowed_branches.map((b: any) => (typeof b === 'object' ? b.id : b)).filter(Boolean)
		: [];

	let sessionsQuery = supabaseAdmin
		.from('inventory_sessions')
		.select('id, branch_id, branch_name, co_alma, des_alma, name, notes, status, created_at')
		.neq('status', 'cerrada')
		.order('created_at', { ascending: false });

	if (allowedBranchIds.length > 0) {
		sessionsQuery = sessionsQuery.in('branch_id', allowedBranchIds);
	}

	const { data: sessionsData, error: sessErr } = await sessionsQuery;
	if (sessErr) {
		console.error('[PHYSICAL INVENTORY LOAD] Sessions error:', sessErr.message);
	}

	const sessions = sessionsData || [];
	const urlSessionId = (url.searchParams.get('session_id') || '').trim();
	const selectedSession =
		sessions.find((s: any) => s.id === urlSessionId) || sessions[0] || null;

	const selectedSessionId = selectedSession?.id || '';
	const activeRound = selectedSession ? getActiveRoundNumber(selectedSession.status) : null;

	let myGroups: any[] = [];
	let assignments: any[] = [];
	let selectedAssignment: any = null;
	let myEntries: any[] = [];
	let round3Targets: any[] = [];
	let profitLocations: any[] = [];
	let allowDecimalsUnits = 'MTS, MTS2, KG';
	let agentWarning: string | null = null;
	const dbError = sessErr ? sessErr.message : null;

	if (selectedSession) {
		const [{ data: memberRows }, { data: siteRows }] = await Promise.all([
			supabaseAdmin
				.from('inventory_group_members')
				.select('group_id, inventory_groups ( id, name, description, is_round3_group )')
				.eq('session_id', selectedSession.id)
				.eq('user_id', profile.id),
			supabaseAdmin
				.from('inventory_sites')
				.select('id, code, name, description, sort_order')
				.eq('session_id', selectedSession.id)
				.eq('active', true)
				.order('sort_order', { ascending: true })
				.order('name', { ascending: true })
		]);

		const groupMap = new Map<string, any>();
		for (const m of memberRows || []) {
			const grp = (m as any).inventory_groups;
			if (grp && grp.id) {
				groupMap.set(grp.id, grp);
			}
		}
		myGroups = [...groupMap.values()];
		const myGroupIds = myGroups.map((g) => g.id);

		const siteMap = new Map<string, any>();
		for (const st of siteRows || []) {
			siteMap.set(st.id, st);
		}

		if (myGroupIds.length > 0 && activeRound) {
			const { data: assignRows } = await supabaseAdmin
				.from('inventory_assignments')
				.select('id, session_id, round_number, site_id, group_id, status, confirmed_at')
				.eq('session_id', selectedSession.id)
				.eq('round_number', activeRound)
				.in('group_id', myGroupIds);

			assignments = (assignRows || [])
				.map((a: any) => ({
					...a,
					site: siteMap.get(a.site_id) || null,
					group: groupMap.get(a.group_id) || null
				}))
				.filter((a: any) => a.site !== null)
				.sort((a: any, b: any) => {
					const so = (a.site?.sort_order ?? 0) - (b.site?.sort_order ?? 0);
					return so !== 0 ? so : String(a.site?.name || '').localeCompare(String(b.site?.name || ''));
				});
		}

		const urlAssignId = (url.searchParams.get('assignment_id') || '').trim();
		selectedAssignment =
			assignments.find((a: any) => a.id === urlAssignId) ||
			(assignments.length === 1 ? assignments[0] : null);

		if (selectedAssignment) {
			myEntries = await fetchAllRows((from, to) =>
				supabaseAdmin
					.from('inventory_count_entries')
					.select('id, assignment_id, round_number, site_id, group_id, co_art, art_des, modelo, ref, co_uni, des_uni, campo7, qty, co_ubicacion_profit, des_ubicacion_profit, status, notes, created_at')
					.eq('assignment_id', selectedAssignment.id)
					.eq('user_id', profile.id)
					.order('created_at', { ascending: false })
					.range(from, to)
			);

			if (activeRound === 3) {
				const rawTargets = await fetchAllRows((from, to) =>
					supabaseAdmin
						.from('inventory_round3_targets')
						.select('id, co_art, art_des, modelo, ref, co_uni, des_uni, campo7, site_id, status')
						.eq('session_id', selectedSession.id)
						.eq('site_id', selectedAssignment.site_id)
						.order('co_art', { ascending: true })
						.range(from, to)
				);

				const myCountedArtSet = new Set(
					myEntries.map((e: any) => String(e.co_art || '').trim().toUpperCase())
				);
				round3Targets = rawTargets.map((t: any) => ({
					...t,
					counted_by_me: myCountedArtSet.has(String(t.co_art || '').trim().toUpperCase())
				}));
			}
		}

		// Cargar catálogo de ubicaciones Profit de la sucursal (sin datos de stock)
		const branch = await getBranchById(selectedSession.branch_id, profile?.allowed_branches || [], fetch);
		if (branch) {
			allowDecimalsUnits = normalizeAllowDecimalsUnits(branch.allow_decimals_units);
			if (branch.agent_url) {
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
					const ubicRes = (await agentClient.request<any>(
						`/ubicaciones?sede_id=${encodeURIComponent(branch.id)}`
					)) as any;
					agentWarning = getAgentError(ubicRes);
					profitLocations = ubicRes?.data || ubicRes?.items || (Array.isArray(ubicRes) ? ubicRes : []);
				} catch (err: any) {
					console.warn('[PHYSICAL INVENTORY LOAD] Error cargando ubicaciones Profit:', err);
					agentWarning = err?.message || 'No se pudo conectar con el agente de la sucursal.';
				}
			} else {
				agentWarning = 'La sucursal de la jornada no tiene un agente configurado.';
			}
		}
	} else if (!dbError) {
		const activeBranches = await getActiveBranches(fetch).catch(() => []);
		const userBranches = allowedBranchIds.length > 0
			? activeBranches.filter((b: any) => allowedBranchIds.includes(b.id))
			: activeBranches;
		const firstBranch = userBranches.find((b: any) => b.agent_url) || userBranches[0] || null;
		agentWarning = userBranches.length > 0 ? await checkAgentHealth(firstBranch, profile, fetch) : null;
	}

	return {
		title: 'Toma Física de Inventario',
		sessions,
		selectedSession,
		selectedSessionId,
		activeRound,
		myGroups,
		assignments,
		selectedAssignment,
		myEntries,
		round3Targets,
		profitLocations,
		allowDecimalsUnits,
		error: dbError,
		agentWarning,
		canCreate: profile?.permissions?.inv_physical_count?.create ?? false,
		canUpdate: profile?.permissions?.inv_physical_count?.update ?? false,
		canDelete: profile?.permissions?.inv_physical_count?.delete ?? false
	};
});

async function verifyAssignmentAccess(
	supabaseAdmin: any,
	assignmentId: string,
	userId: string
): Promise<
	| { ok: false; error: string; status: 400 | 403 | 404 }
	| { ok: true; assign: any; session: any; activeRound: 1 | 2 | 3 }
> {
	const { data: assign, error: assignErr } = await supabaseAdmin
		.from('inventory_assignments')
		.select('id, session_id, round_number, site_id, group_id, status, inventory_sessions ( id, status, branch_id )')
		.eq('id', assignmentId)
		.single();

	if (assignErr || !assign) {
		return { ok: false, error: 'Asignación no encontrada.', status: 404 };
	}

	const sess = (assign as any).inventory_sessions;
	if (!sess || sess.status === 'cerrada') {
		return { ok: false, error: 'La jornada de inventario ya se encuentra cerrada.', status: 400 };
	}

	const activeRound = getActiveRoundNumber(sess.status);
	if (!activeRound || Number(assign.round_number) !== activeRound) {
		return { ok: false, error: 'La ronda de esta asignación no se encuentra activa actualmente.', status: 400 };
	}

	if (assign.status === 'confirmado') {
		return { ok: false, error: 'Este sitio ya fue confirmado y cerrado. Solicita reapertura al supervisor si necesitas corregirlo.', status: 400 };
	}

	const { data: membership } = await supabaseAdmin
		.from('inventory_group_members')
		.select('id')
		.eq('group_id', assign.group_id)
		.eq('user_id', userId)
		.maybeSingle();

	if (!membership) {
		return { ok: false, error: 'No perteneces al grupo asignado a este sitio.', status: 403 };
	}

	return { ok: true, assign, session: sess, activeRound };
}

export const actions: Actions = {
	addEntry: protectAction('inv_physical_count', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();

		const assignmentId = String(fd.get('assignment_id') || '').trim();
		const coArt = String(fd.get('co_art') || '').trim();
		const artDes = String(fd.get('art_des') || coArt).trim();
		const modelo = String(fd.get('modelo') || '').trim();
		const ref = String(fd.get('ref') || '').trim();
		const coUni = String(fd.get('co_uni') || 'UND').trim();
		const desUni = String(fd.get('des_uni') || coUni || 'UND').trim();
		const campo7 = String(fd.get('campo7') || '').trim();
		let coUbicacionProfit = String(fd.get('co_ubicacion_profit') || '').trim().toUpperCase();
		let desUbicacionProfit = String(fd.get('des_ubicacion_profit') || '').trim();
		const notes = String(fd.get('notes') || '').trim().slice(0, 250);
		const qty = Number(fd.get('qty'));

		if (!assignmentId || !coArt) {
			return fail(400, { message: 'Falta la asignación o el código del artículo.' });
		}

		const access = await verifyAssignmentAccess(supabaseAdmin, assignmentId, profile.id);
		if (!access.ok) {
			return fail(access.status, { message: access.error });
		}

		if (!coUbicacionProfit || !desUbicacionProfit) {
			const { data: siteRow } = await supabaseAdmin
				.from('inventory_sites')
				.select('code, name')
				.eq('id', access.assign.site_id)
				.maybeSingle();
			if (!coUbicacionProfit) coUbicacionProfit = String(siteRow?.code || '').trim().toUpperCase();
			if (!desUbicacionProfit) desUbicacionProfit = String(siteRow?.name || coUbicacionProfit).trim();
		}

		const minQty = access.activeRound === 3 ? 0 : 0.00001;
		if (!Number.isFinite(qty) || qty < minQty) {
			return fail(400, {
				message: access.activeRound === 3
					? 'La cantidad contada debe ser mayor o igual a 0.'
					: 'La cantidad contada debe ser mayor a cero.'
			});
		}

		const { data: inserted, error: insErr } = await supabaseAdmin
			.from('inventory_count_entries')
			.insert({
				session_id: access.assign.session_id,
				assignment_id: access.assign.id,
				round_number: access.assign.round_number,
				site_id: access.assign.site_id,
				group_id: access.assign.group_id,
				co_art: coArt,
				art_des: artDes,
				modelo,
				ref,
				co_uni: coUni,
				des_uni: desUni,
				campo7,
				qty,
				co_ubicacion_profit: coUbicacionProfit,
				des_ubicacion_profit: desUbicacionProfit,
				user_id: profile.id,
				user_name: profile.full_name || profile.email || profile.profit_user || 'Usuario',
				status: 'borrador',
				notes
			})
			.select('id, assignment_id, round_number, site_id, group_id, co_art, art_des, modelo, ref, co_uni, des_uni, campo7, qty, co_ubicacion_profit, des_ubicacion_profit, status, notes, created_at')
			.single();

		if (insErr) {
			return fail(500, { message: `Error registrando conteo: ${insErr.message}` });
		}

		if (access.assign.status === 'pendiente') {
			await supabaseAdmin
				.from('inventory_assignments')
				.update({ status: 'en_progreso', updated_at: new Date().toISOString() })
				.eq('id', access.assign.id);
		}

		if (access.activeRound === 3) {
			await supabaseAdmin
				.from('inventory_round3_targets')
				.update({ status: 'contado', assignment_id: access.assign.id })
				.eq('session_id', access.assign.session_id)
				.eq('site_id', access.assign.site_id)
				.eq('co_art', coArt);
		}

		return { success: true, entry: inserted, message: `Registrado: ${artDes} (${qty} ${desUni}).` };
	}, 'create'),

	updateEntry: protectAction('inv_physical_count', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		if (!hasPermission(profile, 'inv_physical_count', 'create') && !hasPermission(profile, 'inv_physical_count', 'update')) {
			return fail(403, { message: 'No tienes permiso para editar registros del conteo.' });
		}
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();

		const entryId = String(fd.get('entry_id') || '').trim();
		const coUbicacionProfit = String(fd.get('co_ubicacion_profit') || '').trim();
		const desUbicacionProfit = String(fd.get('des_ubicacion_profit') || '').trim();
		const qty = Number(fd.get('qty'));

		if (!entryId) {
			return fail(400, { message: 'ID de registro requerido.' });
		}

		const { data: entry, error: fetchErr } = await supabaseAdmin
			.from('inventory_count_entries')
			.select('id, assignment_id, round_number, user_id, status, co_ubicacion_profit, des_ubicacion_profit')
			.eq('id', entryId)
			.single();

		if (fetchErr || !entry) {
			return fail(404, { message: 'Registro de conteo no encontrado.' });
		}
		if (entry.user_id !== profile.id) {
			return fail(403, { message: 'Solo puedes modificar tus propios registros de conteo.' });
		}
		if (entry.status === 'confirmado') {
			return fail(400, { message: 'Este registro ya fue confirmado y no puede editarse.' });
		}

		const access = await verifyAssignmentAccess(supabaseAdmin, entry.assignment_id, profile.id);
		if (!access.ok) {
			return fail(access.status, { message: access.error });
		}

		const minQty = Number(entry.round_number) === 3 ? 0 : 0.00001;
		if (!Number.isFinite(qty) || qty < minQty) {
			return fail(400, { message: 'Cantidad inválida para actualizar el conteo.' });
		}

		const { error: updErr } = await supabaseAdmin
			.from('inventory_count_entries')
			.update({
				qty,
				co_ubicacion_profit: coUbicacionProfit || entry.co_ubicacion_profit || '',
				des_ubicacion_profit: desUbicacionProfit || entry.des_ubicacion_profit || '',
				updated_at: new Date().toISOString()
			})
			.eq('id', entryId);

		if (updErr) {
			return fail(500, { message: updErr.message });
		}

		return { success: true, message: 'Registro actualizado correctamente.' };
	}, 'read'),

	deleteEntry: protectAction('inv_physical_count', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		if (
			!hasPermission(profile, 'inv_physical_count', 'create') &&
			!hasPermission(profile, 'inv_physical_count', 'update') &&
			!hasPermission(profile, 'inv_physical_count', 'delete')
		) {
			return fail(403, { message: 'No tienes permiso para eliminar registros del conteo.' });
		}
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();

		const entryId = String(fd.get('entry_id') || '').trim();
		if (!entryId) return fail(400, { message: 'ID de registro requerido.' });

		const { data: entry, error: fetchErr } = await supabaseAdmin
			.from('inventory_count_entries')
			.select('id, assignment_id, user_id, status')
			.eq('id', entryId)
			.single();

		if (fetchErr || !entry) {
			return fail(404, { message: 'Registro no encontrado.' });
		}
		if (entry.user_id !== profile.id) {
			return fail(403, { message: 'Solo puedes eliminar tus propios registros.' });
		}
		if (entry.status === 'confirmado') {
			return fail(400, { message: 'Este registro ya fue confirmado.' });
		}

		const access = await verifyAssignmentAccess(supabaseAdmin, entry.assignment_id, profile.id);
		if (!access.ok) {
			return fail(access.status, { message: access.error });
		}

		const { error: delErr } = await supabaseAdmin
			.from('inventory_count_entries')
			.delete()
			.eq('id', entryId);

		if (delErr) {
			return fail(500, { message: delErr.message });
		}

		return { success: true, message: 'Registro eliminado del borrador.' };
	}, 'read'),

	confirmSiteEntries: protectAction('inv_physical_count', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();

		const assignmentId = String(fd.get('assignment_id') || '').trim();
		const closeSite = String(fd.get('close_site') || 'false') === 'true';

		if (!assignmentId) return fail(400, { message: 'Asignación requerida.' });

		const access = await verifyAssignmentAccess(supabaseAdmin, assignmentId, profile.id);
		if (!access.ok) {
			return fail(access.status, { message: access.error });
		}

		const nowIso = new Date().toISOString();

		// 1. Confirmar todos los borradores del usuario actual en esta asignación
		const { error: updEntriesErr } = await supabaseAdmin
			.from('inventory_count_entries')
			.update({ status: 'confirmado', updated_at: nowIso })
			.eq('assignment_id', assignmentId)
			.eq('user_id', profile.id)
			.eq('status', 'borrador');

		if (updEntriesErr) {
			return fail(500, { message: updEntriesErr.message });
		}

		let siteClosed = false;
		if (closeSite) {
			// Verificar si quedan borradores de otros integrantes del mismo grupo antes de cerrar el sitio
			const { count: remainingDrafts } = await supabaseAdmin
				.from('inventory_count_entries')
				.select('id', { count: 'exact', head: true })
				.eq('assignment_id', assignmentId)
				.eq('status', 'borrador');

			if ((remainingDrafts || 0) > 0) {
				return {
					success: true,
					siteClosed: false,
					message: `Tus conteos fueron confirmados, pero aún hay ${remainingDrafts} registro(s) en borrador de otros compañeros en este sitio.`
				};
			}

			const { error: closeErr } = await supabaseAdmin
				.from('inventory_assignments')
				.update({
					status: 'confirmado',
					confirmed_at: nowIso,
					confirmed_by: profile.id,
					confirmed_by_name: profile.full_name || profile.email || 'Usuario',
					updated_at: nowIso
				})
				.eq('id', assignmentId);

			if (closeErr) {
				return fail(500, { message: closeErr.message });
			}
			siteClosed = true;
		}

		try {
			await logAction({
				uid: profile?.id ?? null,
				user_email: profile?.email ?? 'system',
				action: 'UPDATE',
				module: 'TOMA_FISICA_CONTEO',
				record_id: assignmentId,
				branch_id: access.session.branch_id,
				old_data: { status: access.assign.status },
				new_data: { status: siteClosed ? 'confirmado' : 'en_progreso', closeSite },
				source: 'cloud'
			});
		} catch (e) {
			console.warn('[TOMA FISICA AUDIT ERROR]:', e);
		}

		return {
			success: true,
			siteClosed,
			message: siteClosed
				? 'Conteo confirmado y sitio marcado como finalizado.'
				: 'Tus registros de conteo han sido confirmados.'
		};
	}, 'create')
};

