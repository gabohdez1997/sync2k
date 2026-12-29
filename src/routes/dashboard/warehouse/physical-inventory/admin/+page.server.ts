import { fail } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { protectLoad, protectAction, hasPermission } from '$lib/server/permissions';
import { AgentClient, getAgentError } from '$lib/server/agent';
import { getSupabaseAdmin } from '$lib/server/supabase';
import { getBranchById, getActiveBranches } from '$lib/server/branches';
import { logAction } from '$lib/server/audit';
import { assertWarehousesAllowed, filterAllowedWarehouses } from '$lib/server/warehousePermissions';
import {
	fetchAllRows,
	insertInChunks,
	loadSessionReconciliation
} from '$lib/server/physical-inventory';

export const load: PageServerLoad = protectLoad('inv_physical_admin', async ({ url, locals, fetch }) => {
	const profile = (locals as any).profile;
	const supabaseAdmin = getSupabaseAdmin(fetch);

	const allActiveBranches = await getActiveBranches(fetch);
	const profileAllowed: string[] = Array.isArray(profile?.allowed_branches)
		? profile.allowed_branches.map((b: any) => (typeof b === 'object' ? b.id : b)).filter(Boolean)
		: [];
	const branches = (profileAllowed.length === 0
		? allActiveBranches
		: allActiveBranches.filter((b) => profileAllowed.includes(b.id))
	).filter((b) => b.agent_url);

	// Jornadas visibles
	let sessQuery = supabaseAdmin
		.from('inventory_sessions')
		.select('*')
		.order('created_at', { ascending: false });
	if (profileAllowed.length > 0) {
		sessQuery = sessQuery.in('branch_id', profileAllowed);
	}
	const { data: sessionsData } = await sessQuery;
	const sessions = sessionsData || [];

	const urlSessionId = (url.searchParams.get('session_id') || '').trim();
	const selectedSession =
		sessions.find((s: any) => s.id === urlSessionId) || sessions[0] || null;

	const selectedBranchId =
		(url.searchParams.get('branch_id') || '').trim() ||
		selectedSession?.branch_id ||
		branches[0]?.id ||
		'';

	const selectedBranchObj =
		branches.find((b) => b.id === selectedBranchId) || branches[0] || null;

	// Almacenes, ubicaciones y catálogos de clasificación Profit de la sucursal activa/seleccionada
	let warehouses: any[] = [];
	let profitLocations: any[] = [];
	let lineas: any[] = [];
	let sublineas: any[] = [];
	let categorias: any[] = [];
	let agentWarning: string | null = branches.length === 0 ? 'No hay sucursales con agente configurado.' : null;

	const catalogBranch = selectedSession
		? await getBranchById(selectedSession.branch_id, branches, fetch)
		: selectedBranchObj;

	const fetchWarehousesBranch = selectedBranchObj || catalogBranch;
	if (fetchWarehousesBranch?.agent_url) {
		try {
			const agentClient = new AgentClient(
				{
					slug: fetchWarehousesBranch.id,
					agent_url: fetchWarehousesBranch.agent_url,
					agent_api_key: fetchWarehousesBranch.agent_token
				},
				profile,
				fetch
			);
			const almaRes = (await agentClient.request<any>('/catalogos/almacenes')) as any;
			const almaErr = getAgentError(almaRes);
			if (almaErr && !agentWarning) agentWarning = almaErr;
			const rawWarehouses = almaRes?.data || almaRes?.items || (Array.isArray(almaRes) ? almaRes : []);
			warehouses = filterAllowedWarehouses(profile, rawWarehouses);
		} catch (e: any) {
			console.warn('[PHYSICAL ADMIN] Error cargando almacenes:', e);
			if (!agentWarning) agentWarning = e?.message || 'No se pudo conectar con el agente de la sucursal.';
		}
	}

	if (catalogBranch?.agent_url) {
		try {
			const agentClient = new AgentClient(
				{
					slug: catalogBranch.id,
					agent_url: catalogBranch.agent_url,
					agent_api_key: catalogBranch.agent_token
				},
				profile,
				fetch
			);
			const ubicQs = new URLSearchParams({ sede_id: catalogBranch.id });
			if (selectedSession?.co_alma) ubicQs.set('co_alma', selectedSession.co_alma);
			const [ubicRes, lineasRes, sublineasRes, categoriasRes] = (await Promise.all([
				agentClient.request<any>(`/ubicaciones?${ubicQs.toString()}`),
				agentClient.request<any>('/catalogos/lineas').catch(() => ({ data: [] })),
				agentClient.request<any>('/catalogos/sublineas').catch(() => ({ data: [] })),
				agentClient.request<any>('/catalogos/categorias').catch(() => ({ data: [] }))
			])) as any[];
			const ubicErr = getAgentError(ubicRes);
			if (ubicErr && !agentWarning) agentWarning = ubicErr;
			profitLocations = ubicRes?.data || ubicRes?.items || (Array.isArray(ubicRes) ? ubicRes : []);
			lineas = lineasRes?.data || lineasRes?.items || (Array.isArray(lineasRes) ? lineasRes : []);
			sublineas = sublineasRes?.data || sublineasRes?.items || (Array.isArray(sublineasRes) ? sublineasRes : []);
			categorias = categoriasRes?.data || categoriasRes?.items || (Array.isArray(categoriasRes) ? categoriasRes : []);
		} catch (e: any) {
			console.warn('[PHYSICAL ADMIN] Error cargando ubicaciones Profit:', e);
			if (!agentWarning) agentWarning = e?.message || 'No se pudo conectar con el agente de la sucursal.';
		}
	}

	// Usuarios disponibles para asignar a grupos
	const { data: profilesData } = await supabaseAdmin
		.from('profiles')
		.select('id, full_name, email, profit_user, active')
		.eq('active', true)
		.order('full_name', { ascending: true });
	const users = profilesData || [];

	let sites: any[] = [];
	let groups: any[] = [];
	let members: any[] = [];
	let assignments: any[] = [];
	let round3Targets: any[] = [];
	let reconciliation: any = null;
	let assignmentStats: Record<string, { entries: number; confirmed: number; drafts: number; units: number }> = {};

	if (selectedSession) {
		const [{ data: membersData }, { data: assignData }, recData] = await Promise.all([
			supabaseAdmin
				.from('inventory_group_members')
				.select('*')
				.eq('session_id', selectedSession.id)
				.order('user_name', { ascending: true }),
			supabaseAdmin
				.from('inventory_assignments')
				.select('*')
				.eq('session_id', selectedSession.id)
				.order('round_number', { ascending: true }),
			loadSessionReconciliation(supabaseAdmin, selectedSession.id, false)
		]);

		members = membersData || [];
		assignments = assignData || [];
		sites = recData.sites;
		groups = recData.groups;
		round3Targets = recData.round3Targets;
		reconciliation = recData.report;

		for (const e of recData.entries) {
			const aid = e.assignment_id;
			if (!assignmentStats[aid]) {
				assignmentStats[aid] = { entries: 0, confirmed: 0, drafts: 0, units: 0 };
			}
			assignmentStats[aid].entries += 1;
			if (e.status === 'confirmado') assignmentStats[aid].confirmed += 1;
			else assignmentStats[aid].drafts += 1;
			assignmentStats[aid].units += Number(e.qty || 0);
		}
	}

	return {
		title: 'Administración y Reportes — Toma Física',
		branches,
		selectedBranchId,
		warehouses,
		profitLocations,
		lineas,
		sublineas,
		categorias,
		users,
		sessions,
		selectedSession,
		sites,
		groups,
		members,
		assignments,
		assignmentStats,
		round3Targets,
		reconciliation,
		agentWarning,
		canCreate: hasPermission(profile, 'inv_physical_admin', 'create'),
		canUpdate: hasPermission(profile, 'inv_physical_admin', 'update'),
		canDelete: hasPermission(profile, 'inv_physical_admin', 'delete'),
		canAuthorize: hasPermission(profile, 'inv_physical_admin', 'authorize')
	};
});

export const actions: Actions = {
	createSession: protectAction('inv_physical_admin', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();

		const branchId = String(fd.get('branch_id') || '').trim();
		const coAlma = String(fd.get('co_alma') || '').trim();
		const desAlma = String(fd.get('des_alma') || coAlma).trim();
		const name = String(fd.get('name') || '').trim();
		const notes = String(fd.get('notes') || '').trim();

		if (!branchId || !coAlma || !name) {
			return fail(400, { message: 'Debe seleccionar sucursal, almacén y nombre de la jornada.' });
		}

		const warehouseErr = assertWarehousesAllowed(profile, [coAlma]);
		if (warehouseErr) {
			return fail(403, { message: warehouseErr });
		}

		const branch = await getBranchById(branchId, profile?.allowed_branches || [], fetch);
		if (!branch || !branch.agent_url) {
			return fail(400, { message: 'Sucursal inválida o sin agente configurado.' });
		}

		// 1. Tomar foto congelada del inventario en Profit Plus (ACT y DES separados)
		const agentClient = new AgentClient(
			{
				slug: branch.id,
				agent_url: branch.agent_url,
				agent_api_key: branch.agent_token
			},
			profile,
			fetch
		);

		const snapRes = (await agentClient.request<any>(
			`/inventario-fisico/snapshot?sede=${encodeURIComponent(branch.id)}&co_alma=${encodeURIComponent(coAlma)}`
		)) as any;

		if (!snapRes?.success || !Array.isArray(snapRes.data)) {
			return fail(500, {
				message: snapRes?.message || 'No se pudo obtener la foto del inventario desde Profit Plus.'
			});
		}

		const nowIso = snapRes.taken_at || new Date().toISOString();
		const { data: createdSession, error: sessErr } = await supabaseAdmin
			.from('inventory_sessions')
			.insert({
				branch_id: branch.id,
				branch_name: branch.name,
				co_alma: coAlma,
				des_alma: desAlma,
				name,
				notes,
				status: 'ronda_1',
				snapshot_taken_at: nowIso,
				snapshot_count: snapRes.data.length,
				created_by: profile.id,
				created_by_name: profile.full_name || profile.email || 'Admin'
			})
			.select('*')
			.single();

		if (sessErr || !createdSession) {
			return fail(500, { message: sessErr?.message || 'No se pudo crear la jornada.' });
		}

		try {
			const snapRows = snapRes.data.map((r: any) => ({
				session_id: createdSession.id,
				co_art: String(r.co_art || '').trim(),
				art_des: String(r.art_des || r.co_art || '').trim(),
				modelo: String(r.modelo || '').trim(),
				ref: String(r.ref || '').trim(),
				co_uni: String(r.co_uni || 'UND').trim(),
				des_uni: String(r.des_uni || r.co_uni || 'UND').trim(),
				co_lin: String(r.co_lin || '').trim(),
				lin_des: String(r.lin_des || '').trim(),
				co_cat: String(r.co_cat || '').trim(),
				cat_des: String(r.cat_des || '').trim(),
				campo7: String(r.campo7 || '').trim(),
				stock_act: Number(r.stock_act || 0),
				stock_des: Number(r.stock_des || 0),
				co_ubicacion: String(r.co_ubicacion || '').trim(),
				co_ubicacion2: String(r.co_ubicacion2 || '').trim(),
				co_ubicacion3: String(r.co_ubicacion3 || '').trim()
			})).filter((r: any) => r.co_art);

			await insertInChunks(supabaseAdmin, 'inventory_system_snapshots', snapRows, 500);

			await logAction({
				uid: profile?.id ?? null,
				user_email: profile?.email ?? 'system',
				action: 'CREATE',
				module: 'TOMA_FISICA_ADMIN',
				record_id: createdSession.id,
				branch_id: branch.id,
				new_data: { name, co_alma: coAlma, snapshot_count: snapRows.length },
				source: 'cloud'
			});

			return {
				success: true,
				sessionId: createdSession.id,
				message: `Jornada "${name}" creada con foto de ${snapRows.length} artículos en ${desAlma}.`
			};
		} catch (err: any) {
			await supabaseAdmin.from('inventory_sessions').delete().eq('id', createdSession.id);
			return fail(500, { message: err?.message || 'Error guardando snapshot de inventario.' });
		}
	}, 'create'),

	refreshSnapshot: protectAction('inv_physical_admin', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();

		const sessionId = String(fd.get('session_id') || '').trim();
		const rawScope = String(fd.get('scope') || 'all').trim();
		const scope: 'all' | 'uncounted_only' = rawScope === 'uncounted_only' ? 'uncounted_only' : 'all';

		if (!sessionId) {
			return fail(400, { message: 'Debe indicar la jornada de inventario.' });
		}

		const { data: session, error: sessErr } = await supabaseAdmin
			.from('inventory_sessions')
			.select('*')
			.eq('id', sessionId)
			.single();

		if (sessErr || !session) {
			return fail(404, { message: 'Jornada de inventario no encontrada.' });
		}
		if (session.status === 'cerrada') {
			return fail(400, { message: 'No se puede actualizar la foto de una jornada cerrada.' });
		}

		const warehouseErr = assertWarehousesAllowed(profile, [session.co_alma]);
		if (warehouseErr) {
			return fail(403, { message: warehouseErr });
		}

		const branch = await getBranchById(session.branch_id, profile?.allowed_branches || [], fetch);
		if (!branch || !branch.agent_url) {
			return fail(400, { message: 'Sucursal inválida o sin agente configurado.' });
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

		const snapRes = (await agentClient.request<any>(
			`/inventario-fisico/snapshot?sede=${encodeURIComponent(branch.id)}&co_alma=${encodeURIComponent(session.co_alma)}`
		)) as any;

		if (!snapRes?.success || !Array.isArray(snapRes.data)) {
			return fail(500, {
				message: snapRes?.message || 'No se pudo obtener la foto actualizada desde Profit Plus.'
			});
		}

		const nowIso = snapRes.taken_at || new Date().toISOString();
		const snapRows = snapRes.data
			.map((r: any) => ({
				session_id: sessionId,
				co_art: String(r.co_art || '').trim(),
				art_des: String(r.art_des || r.co_art || '').trim(),
				modelo: String(r.modelo || '').trim(),
				ref: String(r.ref || '').trim(),
				co_uni: String(r.co_uni || 'UND').trim(),
				des_uni: String(r.des_uni || r.co_uni || 'UND').trim(),
				co_lin: String(r.co_lin || '').trim(),
				lin_des: String(r.lin_des || '').trim(),
				co_cat: String(r.co_cat || '').trim(),
				cat_des: String(r.cat_des || '').trim(),
				campo7: String(r.campo7 || '').trim(),
				stock_act: Number(r.stock_act || 0),
				stock_des: Number(r.stock_des || 0),
				co_ubicacion: String(r.co_ubicacion || '').trim(),
				co_ubicacion2: String(r.co_ubicacion2 || '').trim(),
				co_ubicacion3: String(r.co_ubicacion3 || '').trim()
			}))
			.filter((r: any) => r.co_art);

		let rowsToUpsert = snapRows;
		let preservedCount = 0;

		if (scope === 'uncounted_only') {
			const countedEntries = await fetchAllRows<any>(() =>
				supabaseAdmin
					.from('inventory_count_entries')
					.select('co_art')
					.eq('session_id', sessionId)
			);
			const countedSet = new Set(
				(countedEntries || [])
					.map((e: any) => String(e.co_art || '').trim().toUpperCase())
					.filter(Boolean)
			);
			rowsToUpsert = snapRows.filter((r: any) => !countedSet.has(r.co_art.toUpperCase()));
			preservedCount = snapRows.length - rowsToUpsert.length;
		}

		try {
			const CHUNK_SIZE = 500;
			for (let i = 0; i < rowsToUpsert.length; i += CHUNK_SIZE) {
				const chunk = rowsToUpsert.slice(i, i + CHUNK_SIZE);
				const { error: upsErr } = await supabaseAdmin
					.from('inventory_system_snapshots')
					.upsert(chunk, { onConflict: 'session_id,co_art' });
				if (upsErr) throw new Error(upsErr.message);
			}

			const { error: sessUpdErr } = await supabaseAdmin
				.from('inventory_sessions')
				.update({
					snapshot_taken_at: nowIso,
					snapshot_count: snapRows.length,
					updated_at: nowIso
				})
				.eq('id', sessionId);

			if (sessUpdErr) throw new Error(sessUpdErr.message);

			await logAction({
				uid: profile?.id ?? null,
				user_email: profile?.email ?? 'system',
				action: 'UPDATE',
				module: 'TOMA_FISICA_ADMIN',
				record_id: sessionId,
				branch_id: branch.id,
				new_data: {
					scope,
					updated_rows: rowsToUpsert.length,
					preserved_counted: preservedCount,
					total_catalog: snapRows.length
				},
				source: 'cloud'
			});

			const msg =
				scope === 'uncounted_only'
					? `Foto actualizada para ${rowsToUpsert.length} artículo(s) no contados (${preservedCount} ya contados se conservaron).`
					: `Foto del sistema actualizada para todo el catálogo (${rowsToUpsert.length} artículos).`;

			return { success: true, message: msg };
		} catch (err: any) {
			return fail(500, { message: err?.message || 'Error actualizando la foto de inventario.' });
		}
	}, 'update'),

	updateSessionStatus: protectAction('inv_physical_admin', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();

		const sessionId = String(fd.get('session_id') || '').trim();
		const status = String(fd.get('status') || '').trim();
		const allowed = ['abierta', 'ronda_1', 'ronda_2', 'ronda_3', 'cerrada'];
		if (!sessionId || !allowed.includes(status)) {
			return fail(400, { message: 'Estado o jornada inválida.' });
		}

		const updatePayload: Record<string, any> = {
			status,
			updated_at: new Date().toISOString()
		};
		if (status === 'cerrada') {
			updatePayload.closed_at = new Date().toISOString();
		}

		const { error: updErr } = await supabaseAdmin
			.from('inventory_sessions')
			.update(updatePayload)
			.eq('id', sessionId);

		if (updErr) return fail(500, { message: updErr.message });

		try {
			await logAction({
				uid: profile?.id ?? null,
				user_email: profile?.email ?? 'system',
				action: 'UPDATE',
				module: 'TOMA_FISICA_ADMIN',
				record_id: sessionId,
				new_data: { status },
				source: 'cloud'
			});
		} catch {}

		return { success: true, message: `Estado de jornada actualizado a "${status}".` };
	}, 'update'),

	updateSession: protectAction('inv_physical_admin', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();

		const sessionId = String(fd.get('session_id') || '').trim();
		const name = String(fd.get('name') || '').trim();
		if (!sessionId || !name) {
			return fail(400, { message: 'Debe indicar la jornada y un nombre válido.' });
		}

		const { error: updErr } = await supabaseAdmin
			.from('inventory_sessions')
			.update({
				name,
				updated_at: new Date().toISOString()
			})
			.eq('id', sessionId);

		if (updErr) return fail(500, { message: updErr.message });

		try {
			await logAction({
				uid: profile?.id ?? null,
				user_email: profile?.email ?? 'system',
				action: 'UPDATE',
				module: 'TOMA_FISICA_ADMIN',
				record_id: sessionId,
				new_data: { name },
				source: 'cloud'
			});
		} catch {}

		return { success: true, message: `Jornada actualizada a "${name}".` };
	}, 'update'),

	createSites: protectAction('inv_physical_admin', async ({ request, fetch }) => {
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();
		const sessionId = String(fd.get('session_id') || '').trim();
		const bulkNames = String(fd.get('bulk_names') || '').trim();
		const description = String(fd.get('description') || '').trim();

		if (!sessionId || !bulkNames) {
			return fail(400, { message: 'Debe indicar al menos un nombre de Sitio.' });
		}

		const names = [...new Set(
			bulkNames
				.split(/[\r\n,]+/)
				.map((s) => s.trim())
				.filter(Boolean)
		)];

		if (names.length === 0) {
			return fail(400, { message: 'No se detectaron nombres válidos de sitios.' });
		}

		const { count: existingCount } = await supabaseAdmin
			.from('inventory_sites')
			.select('id', { count: 'exact', head: true })
			.eq('session_id', sessionId);

		let order = existingCount || 0;
		const rows = names.map((name, idx) => ({
			session_id: sessionId,
			code: `SIT-${String(order + idx + 1).padStart(2, '0')}`,
			name,
			description: names.length === 1 ? description : '',
			sort_order: order + idx + 1,
			active: true
		}));

		const { error: insErr } = await supabaseAdmin
			.from('inventory_sites')
			.upsert(rows, { onConflict: 'session_id,name' });

		if (insErr) return fail(500, { message: insErr.message });
		return { success: true, message: `${names.length} sitio(s) guardado(s).` };
	}, 'create'),

	deleteSite: protectAction('inv_physical_admin', async ({ request, fetch }) => {
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();
		const siteId = String(fd.get('site_id') || '').trim();
		if (!siteId) return fail(400, { message: 'Sitio requerido.' });

		const { count: entryCount } = await supabaseAdmin
			.from('inventory_count_entries')
			.select('id', { count: 'exact', head: true })
			.eq('site_id', siteId);

		if ((entryCount || 0) > 0) {
			return fail(400, { message: 'No puedes eliminar un Sitio que ya tiene conteos registrados.' });
		}

		const { error: delErr } = await supabaseAdmin
			.from('inventory_sites')
			.delete()
			.eq('id', siteId);

		if (delErr) return fail(500, { message: delErr.message });
		return { success: true, message: 'Sitio eliminado.' };
	}, 'delete'),

	createGroup: protectAction('inv_physical_admin', async ({ request, fetch }) => {
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();
		const sessionId = String(fd.get('session_id') || '').trim();
		const name = String(fd.get('name') || '').trim();
		const description = String(fd.get('description') || '').trim();
		const isRound3 = String(fd.get('is_round3_group') || 'false') === 'true';

		if (!sessionId || !name) {
			return fail(400, { message: 'Nombre de grupo y jornada requeridos.' });
		}

		const { error: insErr } = await supabaseAdmin
			.from('inventory_groups')
			.insert({
				session_id: sessionId,
				name,
				description,
				is_round3_group: isRound3
			});

		if (insErr) return fail(400, { message: insErr.message });
		return { success: true, message: `Grupo "${name}" creado.` };
	}, 'create'),

	updateGroup: protectAction('inv_physical_admin', async ({ request, fetch }) => {
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();
		const groupId = String(fd.get('group_id') || '').trim();
		const name = String(fd.get('name') || '').trim();
		const description = String(fd.get('description') || '').trim();
		const isRound3 = String(fd.get('is_round3_group') || 'false') === 'true';

		if (!groupId || !name) {
			return fail(400, { message: 'ID y nombre del grupo son obligatorios.' });
		}

		const { error: updErr } = await supabaseAdmin
			.from('inventory_groups')
			.update({
				name,
				description,
				is_round3_group: isRound3
			})
			.eq('id', groupId);

		if (updErr) return fail(400, { message: updErr.message });
		return { success: true, message: `Grupo "${name}" actualizado.` };
	}, 'update'),

	deleteGroup: protectAction('inv_physical_admin', async ({ request, fetch }) => {
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();
		const groupId = String(fd.get('group_id') || '').trim();
		if (!groupId) return fail(400, { message: 'Grupo requerido.' });

		const { count: entryCount } = await supabaseAdmin
			.from('inventory_count_entries')
			.select('id', { count: 'exact', head: true })
			.eq('group_id', groupId);

		if ((entryCount || 0) > 0) {
			return fail(400, { message: 'No puedes eliminar un Grupo que ya tiene conteos registrados.' });
		}

		const { error: delErr } = await supabaseAdmin
			.from('inventory_groups')
			.delete()
			.eq('id', groupId);

		if (delErr) return fail(500, { message: delErr.message });
		return { success: true, message: 'Grupo eliminado.' };
	}, 'delete'),

	addGroupMember: protectAction('inv_physical_admin', async ({ request, fetch }) => {
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();
		const sessionId = String(fd.get('session_id') || '').trim();
		const groupId = String(fd.get('group_id') || '').trim();
		const userId = String(fd.get('user_id') || '').trim();

		if (!sessionId || !groupId || !userId) {
			return fail(400, { message: 'Debe seleccionar grupo y usuario.' });
		}

		const { data: userRow, error: userErr } = await supabaseAdmin
			.from('profiles')
			.select('id, full_name, email')
			.eq('id', userId)
			.single();

		if (userErr || !userRow) {
			return fail(404, { message: 'Usuario no encontrado.' });
		}

		const { error: insErr } = await supabaseAdmin
			.from('inventory_group_members')
			.upsert(
				{
					session_id: sessionId,
					group_id: groupId,
					user_id: userRow.id,
					user_name: userRow.full_name || userRow.email || 'Usuario',
					user_email: userRow.email || ''
				},
				{ onConflict: 'group_id,user_id' }
			);

		if (insErr) return fail(500, { message: insErr.message });
		return { success: true, message: `Usuario ${userRow.full_name || userRow.email} asignado al grupo.` };
	}, 'update'),

	addGuestMember: protectAction('inv_physical_admin', async ({ request, fetch }) => {
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();
		const sessionId = String(fd.get('session_id') || '').trim();
		const groupId = String(fd.get('group_id') || '').trim();
		const guestName = String(fd.get('guest_name') || '').trim();

		if (!sessionId || !groupId || !guestName) {
			return fail(400, { message: 'Debe indicar el grupo y el nombre del integrante de apoyo.' });
		}

		const { error: insErr } = await supabaseAdmin
			.from('inventory_group_members')
			.insert({
				session_id: sessionId,
				group_id: groupId,
				user_id: crypto.randomUUID(),
				user_name: guestName,
				user_email: 'apoyo'
			});

		if (insErr) return fail(500, { message: insErr.message });
		return { success: true, message: `"${guestName}" agregado como apoyo al grupo.` };
	}, 'update'),

	removeGroupMember: protectAction('inv_physical_admin', async ({ request, fetch }) => {
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();
		const memberId = String(fd.get('member_id') || '').trim();
		if (!memberId) return fail(400, { message: 'Miembro requerido.' });

		const { error: delErr } = await supabaseAdmin
			.from('inventory_group_members')
			.delete()
			.eq('id', memberId);

		if (delErr) return fail(500, { message: delErr.message });
		return { success: true, message: 'Usuario removido del grupo.' };
	}, 'update'),

	saveAssignment: protectAction('inv_physical_admin', async ({ request, fetch }) => {
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();
		const sessionId = String(fd.get('session_id') || '').trim();
		const siteId = String(fd.get('site_id') || '').trim();
		const groupId = String(fd.get('group_id') || '').trim();
		const roundNumber = parseInt(String(fd.get('round_number') || '0'), 10);

		if (!sessionId || !siteId || !groupId || ![1, 2, 3].includes(roundNumber)) {
			return fail(400, { message: 'Datos inválidos para la asignación.' });
		}

		if (roundNumber === 2) {
			const { data: r1Assign } = await supabaseAdmin
				.from('inventory_assignments')
				.select('group_id')
				.eq('session_id', sessionId)
				.eq('round_number', 1)
				.eq('site_id', siteId)
				.maybeSingle();

			if (r1Assign && r1Assign.group_id === groupId) {
				return fail(400, {
					message: 'En el 2do conteo el grupo asignado al sitio debe ser DISTINTO al del 1er conteo.'
				});
			}
		}

		const { error: upsErr } = await supabaseAdmin
			.from('inventory_assignments')
			.upsert(
				{
					session_id: sessionId,
					round_number: roundNumber,
					site_id: siteId,
					group_id: groupId,
					updated_at: new Date().toISOString()
				},
				{ onConflict: 'session_id,round_number,site_id' }
			);

		if (upsErr) return fail(500, { message: upsErr.message });
		return { success: true, message: `Asignación de Ronda ${roundNumber} guardada.` };
	}, 'update'),

	bulkAssignLocations: protectAction('inv_physical_admin', async ({ request, fetch }) => {
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();
		const sessionId = String(fd.get('session_id') || '').trim();
		const groupId = String(fd.get('group_id') || '').trim();
		const roundNumber = parseInt(String(fd.get('round_number') || '1'), 10) || 1;
		const locationsRaw = String(fd.get('locations_json') || '[]');

		if (!sessionId || !groupId || ![1, 2, 3].includes(roundNumber)) {
			return fail(400, { message: 'Selecciona la jornada y un grupo válido.' });
		}

		let parsedLocs: Array<{ code?: string; name?: string }> = [];
		try {
			parsedLocs = JSON.parse(locationsRaw);
		} catch {
			return fail(400, { message: 'Formato inválido de ubicaciones seleccionadas.' });
		}

		const normalizedLocs = parsedLocs
			.map((l) => ({
				code: String(l?.code || '').trim().toUpperCase(),
				name: String(l?.name || l?.code || '').trim()
			}))
			.filter((l) => l.code);

		if (normalizedLocs.length === 0) {
			return fail(400, { message: 'Selecciona al menos una ubicación de Profit Plus.' });
		}

		// Cargar ubicaciones existentes en la jornada
		const { data: existingSites, error: sitesErr } = await supabaseAdmin
			.from('inventory_sites')
			.select('id, code, name, sort_order')
			.eq('session_id', sessionId);

		if (sitesErr) return fail(500, { message: sitesErr.message });

		const siteByCode = new Map<string, any>();
		let maxOrder = 0;
		for (const s of existingSites || []) {
			const c = String(s.code || '').trim().toUpperCase();
			if (c) siteByCode.set(c, s);
			if (Number(s.sort_order || 0) > maxOrder) maxOrder = Number(s.sort_order || 0);
		}

		const toInsert: any[] = [];
		for (const loc of normalizedLocs) {
			if (!siteByCode.has(loc.code)) {
				maxOrder += 1;
				toInsert.push({
					session_id: sessionId,
					code: loc.code,
					name: loc.name || loc.code,
					description: 'Ubicación Profit Plus',
					sort_order: maxOrder
				});
			}
		}

		if (toInsert.length > 0) {
			const { data: insertedSites, error: insSitesErr } = await supabaseAdmin
				.from('inventory_sites')
				.insert(toInsert)
				.select('id, code, name, sort_order');

			if (insSitesErr) return fail(500, { message: insSitesErr.message });
			for (const s of insertedSites || []) {
				siteByCode.set(String(s.code || '').trim().toUpperCase(), s);
			}
		}

		const siteIds = normalizedLocs
			.map((l) => siteByCode.get(l.code)?.id)
			.filter(Boolean);

		if (roundNumber === 2 && siteIds.length > 0) {
			const { data: r1Assigns } = await supabaseAdmin
				.from('inventory_assignments')
				.select('site_id, group_id')
				.eq('session_id', sessionId)
				.eq('round_number', 1)
				.in('site_id', siteIds);

			const conflict = (r1Assigns || []).find((a: any) => a.group_id === groupId);
			if (conflict) {
				return fail(400, {
					message: 'En el 2do conteo el grupo asignado debe ser distinto al de Ronda 1 en todas las ubicaciones seleccionadas.'
				});
			}
		}

		const nowIso = new Date().toISOString();
		const upsertRows = siteIds.map((siteId: string) => ({
			session_id: sessionId,
			round_number: roundNumber,
			site_id: siteId,
			group_id: groupId,
			updated_at: nowIso
		}));

		const { error: upsErr } = await supabaseAdmin
			.from('inventory_assignments')
			.upsert(upsertRows, { onConflict: 'session_id,round_number,site_id' });

		if (upsErr) return fail(500, { message: upsErr.message });
		return {
			success: true,
			message: `${siteIds.length} ubicación(es) asociada(s) al grupo en Ronda ${roundNumber}.`
		};
	}, 'update'),

	swapRound2Assignments: protectAction('inv_physical_admin', async ({ request, fetch }) => {
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();
		const sessionId = String(fd.get('session_id') || '').trim();
		if (!sessionId) return fail(400, { message: 'Jornada requerida.' });

		const [{ data: r1List }, { data: r2List }, { data: siteList }, { data: groupList }] = await Promise.all([
			supabaseAdmin
				.from('inventory_assignments')
				.select('site_id, group_id')
				.eq('session_id', sessionId)
				.eq('round_number', 1),
			supabaseAdmin
				.from('inventory_assignments')
				.select('site_id, group_id, status')
				.eq('session_id', sessionId)
				.eq('round_number', 2),
			supabaseAdmin
				.from('inventory_sites')
				.select('id, sort_order, name')
				.eq('session_id', sessionId)
				.order('sort_order', { ascending: true }),
			supabaseAdmin
				.from('inventory_groups')
				.select('id, is_round3_group')
				.eq('session_id', sessionId)
		]);

		const r1BySite = new Map<string, string>();
		for (const row of r1List || []) {
			r1BySite.set(row.site_id, row.group_id);
		}

		const activeSites = (siteList || []).filter((s: any) => r1BySite.has(s.id));
		if (activeSites.length === 0) {
			return fail(400, { message: 'Primero asigna grupos a los sitios en Ronda 1.' });
		}

		const normalGroups = (groupList || []).filter((g: any) => !g.is_round3_group);
		const distinctR1Groups = [...new Set(activeSites.map((s: any) => r1BySite.get(s.id)!))];
		const candidatePool: string[] =
			normalGroups.length >= 2
				? normalGroups.map((g: any) => String(g.id))
				: distinctR1Groups;

		if (candidatePool.length < 2) {
			return fail(400, { message: 'Se necesitan al menos 2 grupos distintos para intercambiar los sitios en Ronda 2.' });
		}

		const r2Count = new Map<string, number>();
		for (const gid of candidatePool) r2Count.set(gid, 0);

		const lockedR2Sites = new Set<string>();
		for (const row of r2List || []) {
			const status = String(row.status || 'pendiente').toLowerCase();
			if (status !== 'pendiente') {
				lockedR2Sites.add(row.site_id);
				if (row.group_id) {
					r2Count.set(String(row.group_id), (r2Count.get(String(row.group_id)) || 0) + 1);
				}
			}
		}

		const sitesToAssign = activeSites.filter((s: any) => !lockedR2Sites.has(s.id));
		if (sitesToAssign.length === 0) {
			return fail(400, { message: 'Todos los sitios de Ronda 2 ya están iniciados o confirmados.' });
		}

		// Agrupar sitios pendientes por grupo de R1 e intercalar por rebanada (slice)
		const buckets = new Map<string, any[]>();
		for (const s of sitesToAssign) {
			const g1 = String(r1BySite.get(s.id)!);
			if (!buckets.has(g1)) buckets.set(g1, []);
			buckets.get(g1)!.push(s);
		}
		const bucketOrder = [
			...candidatePool.filter((gid) => buckets.has(gid)),
			...[...buckets.keys()].filter((gid) => !candidatePool.includes(gid))
		];
		const maxLen = Math.max(...bucketOrder.map((gid) => buckets.get(gid)!.length));
		const interleaved: Array<{ site: any; g1: string; sliceIdx: number }> = [];
		for (let sliceIdx = 0; sliceIdx < maxLen; sliceIdx++) {
			for (const g1 of bucketOrder) {
				const arr = buckets.get(g1)!;
				if (sliceIdx < arr.length) {
					interleaved.push({ site: arr[sliceIdx], g1, sliceIdx });
				}
			}
		}

		const nowIso = new Date().toISOString();
		const rows = interleaved.map(({ site, g1, sliceIdx }) => {
			const r1Idx = candidatePool.indexOf(g1);
			const startOffset = ((r1Idx >= 0 ? r1Idx : 0) + 1 + sliceIdx) % candidatePool.length;

			const eligible: Array<{ gid: string; count: number; rotDist: number }> = [];
			for (let i = 0; i < candidatePool.length; i++) {
				const gid = candidatePool[i];
				if (gid === g1) continue;
				const rotDist = (i - startOffset + candidatePool.length) % candidatePool.length;
				eligible.push({ gid, count: r2Count.get(gid) || 0, rotDist });
			}
			eligible.sort((a, b) => a.count - b.count || a.rotDist - b.rotDist);

			const chosen = eligible[0]?.gid || candidatePool.find((gid) => gid !== g1)!;
			r2Count.set(chosen, (r2Count.get(chosen) || 0) + 1);

			return {
				session_id: sessionId,
				round_number: 2,
				site_id: site.id,
				group_id: chosen,
				status: 'pendiente',
				updated_at: nowIso
			};
		});

		const { error: upsErr } = await supabaseAdmin
			.from('inventory_assignments')
			.upsert(rows, { onConflict: 'session_id,round_number,site_id' });

		if (upsErr) return fail(500, { message: upsErr.message });
		const preservedNote =
			lockedR2Sites.size > 0
				? ` (${lockedR2Sites.size} sitio(s) ya iniciados/confirmados se conservaron sin cambios.)`
				: '';
		return {
			success: true,
			message: `Intercambio equilibrado generado para ${rows.length} sitio(s) en Ronda 2.${preservedNote}`
		};
	}, 'update'),

	reopenAssignment: protectAction('inv_physical_admin', async ({ request, fetch }) => {
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();
		const assignmentId = String(fd.get('assignment_id') || '').trim();
		if (!assignmentId) return fail(400, { message: 'Asignación requerida.' });

		const nowIso = new Date().toISOString();
		const { error: updErr } = await supabaseAdmin
			.from('inventory_assignments')
			.update({
				status: 'en_progreso',
				confirmed_at: null,
				confirmed_by: null,
				confirmed_by_name: null,
				updated_at: nowIso
			})
			.eq('id', assignmentId);

		if (updErr) return fail(500, { message: updErr.message });

		const { error: entriesErr } = await supabaseAdmin
			.from('inventory_count_entries')
			.update({ status: 'borrador', updated_at: nowIso })
			.eq('assignment_id', assignmentId)
			.eq('status', 'confirmado');

		if (entriesErr) return fail(500, { message: entriesErr.message });

		return { success: true, message: 'Sitio reabierto. Los registros volvieron a borrador para permitir editar o eliminar.' };
	}, 'update'),

	generateRound3: protectAction('inv_physical_admin', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		const supabaseAdmin = getSupabaseAdmin(fetch);
		const fd = await request.formData();

		const sessionId = String(fd.get('session_id') || '').trim();
		const round3GroupId = String(fd.get('round3_group_id') || '').trim();

		if (!sessionId || !round3GroupId) {
			return fail(400, { message: 'Debe seleccionar el 3er Grupo encargado del desempate.' });
		}

		const { report } = await loadSessionReconciliation(supabaseAdmin, sessionId, false);
		const candidates = report.round3_candidates;

		if (candidates.length === 0) {
			return fail(400, {
				message: 'No hay discrepancias entre el 1er y 2do conteo. No se requiere 3er conteo.'
			});
		}

		// Marcar grupo como grupo de ronda 3
		await supabaseAdmin
			.from('inventory_groups')
			.update({ is_round3_group: true })
			.eq('id', round3GroupId);

		// Crear asignaciones Ronda 3 para los sitios afectados
		const uniqueSites = [...new Set(candidates.map((c) => c.site_id))];
		const assignRows = uniqueSites.map((siteId) => ({
			session_id: sessionId,
			round_number: 3,
			site_id: siteId,
			group_id: round3GroupId,
			status: 'pendiente',
			updated_at: new Date().toISOString()
		}));

		const { data: savedAssigns, error: assignErr } = await supabaseAdmin
			.from('inventory_assignments')
			.upsert(assignRows, { onConflict: 'session_id,round_number,site_id' })
			.select('id, site_id');

		if (assignErr) return fail(500, { message: assignErr.message });

		const assignBySite = new Map<string, string>();
		for (const a of savedAssigns || []) {
			assignBySite.set(a.site_id, a.id);
		}

		const targetRows = candidates.map((c) => ({
			session_id: sessionId,
			co_art: c.co_art,
			art_des: c.art_des,
			modelo: c.modelo,
			ref: c.ref,
			co_uni: c.co_uni,
			des_uni: c.des_uni,
			campo7: c.campo7,
			site_id: c.site_id,
			assignment_id: assignBySite.get(c.site_id) || null
		}));

		// Upsert por bloques sin sobrescribir targets ya marcados como 'contado'
		for (let i = 0; i < targetRows.length; i += 500) {
			const chunk = targetRows.slice(i, i + 500);
			const { error: tErr } = await supabaseAdmin
				.from('inventory_round3_targets')
				.upsert(chunk, { onConflict: 'session_id,co_art,site_id', ignoreDuplicates: true });
			if (tErr) return fail(500, { message: tErr.message });
		}

		await supabaseAdmin
			.from('inventory_sessions')
			.update({ status: 'ronda_3', updated_at: new Date().toISOString() })
			.eq('id', sessionId);

		try {
			await logAction({
				uid: profile?.id ?? null,
				user_email: profile?.email ?? 'system',
				action: 'UPDATE',
				module: 'TOMA_FISICA_ADMIN',
				record_id: sessionId,
				new_data: { round3_targets: targetRows.length, round3_group_id: round3GroupId },
				source: 'cloud'
			});
		} catch {}

		return {
			success: true,
			message: `Cola de 3er conteo generada: ${targetRows.length} discrepancia(s) en ${uniqueSites.length} sitio(s).`
		};
	}, 'update'),

	applyProfitLocations: protectAction('inv_physical_admin', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		if (!hasPermission(profile, 'inv_physical_admin', 'authorize')) {
			return fail(403, { message: 'No tienes permiso de AUTORIZACIÓN para aplicar ubicaciones en Profit Plus.' });
		}

		const fd = await request.formData();
		const sessionId = String(fd.get('session_id') || '').trim();
		const password = String(fd.get('password') || '');
		const rawUpdates = String(fd.get('location_updates') || '[]');

		if (!sessionId || !password) {
			return fail(400, { message: 'Debe ingresar su contraseña de confirmación.' });
		}

		const email = (locals as any).session?.user?.email;
		if (!email) return fail(401, { message: 'Sesión no válida.' });
		const { error: authErr } = await (locals as any).supabase.auth.signInWithPassword({ email, password });
		if (authErr) return fail(401, { message: 'Contraseña de confirmación incorrecta.' });

		let updates: Array<{ co_art: string; co_ubicacion: string; co_ubicacion2: string; co_ubicacion3: string }> = [];
		try {
			updates = JSON.parse(rawUpdates);
		} catch {
			return fail(400, { message: 'Formato inválido en las ubicaciones seleccionadas.' });
		}

		if (!Array.isArray(updates) || updates.length === 0) {
			return fail(400, { message: 'Debe seleccionar al menos un artículo para actualizar en Profit.' });
		}

		const supabaseAdmin = getSupabaseAdmin(fetch);
		const { data: session } = await supabaseAdmin
			.from('inventory_sessions')
			.select('*')
			.eq('id', sessionId)
			.single();

		if (!session) return fail(404, { message: 'Jornada no encontrada.' });

		const branch = await getBranchById(session.branch_id, profile?.allowed_branches || [], fetch);
		if (!branch || !branch.agent_url) {
			return fail(400, { message: 'Sucursal sin agente configurado.' });
		}

		let coSucu = '01';
		if (Array.isArray(branch.profit_branch_codes) && branch.profit_branch_codes.length > 0) {
			const def = branch.profit_branch_codes.find((c: any) => c?.is_default || c?.isDefault);
			coSucu = String((def || branch.profit_branch_codes[0])?.code || '01').trim();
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

		let okCount = 0;
		const errors: string[] = [];

		for (const u of updates) {
			const coArt = String(u.co_art || '').trim();
			if (!coArt) continue;
			try {
				const res = (await agentClient.request<any>(
					`/articulos/${encodeURIComponent(coArt)}/ubicaciones`,
					{
						method: 'PUT',
						body: JSON.stringify({
							co_alma: session.co_alma,
							sede: branch.id,
							co_sucu: coSucu,
							co_ubicacion: String(u.co_ubicacion || '').trim(),
							co_ubicacion2: String(u.co_ubicacion2 || '').trim(),
							co_ubicacion3: String(u.co_ubicacion3 || '').trim(),
							usuario_id: profile?.profit_user || 'ADMIN'
						})
					}
				)) as any;

				if (res?.success === false) {
					errors.push(`${coArt}: ${res.message || 'Error del agente'}`);
				} else {
					okCount += 1;
					await supabaseAdmin
						.from('inventory_system_snapshots')
						.update({
							co_ubicacion: String(u.co_ubicacion || '').trim(),
							co_ubicacion2: String(u.co_ubicacion2 || '').trim(),
							co_ubicacion3: String(u.co_ubicacion3 || '').trim()
						})
						.eq('session_id', sessionId)
						.eq('co_art', coArt);
				}
			} catch (err: any) {
				errors.push(`${coArt}: ${err?.message || 'Error de conexión'}`);
			}
		}

		try {
			await logAction({
				uid: profile?.id ?? null,
				user_email: profile?.email ?? 'system',
				action: 'UPDATE',
				module: 'TOMA_FISICA_UBICACIONES',
				record_id: sessionId,
				branch_id: branch.id,
				new_data: { okCount, failedCount: errors.length, items: updates.map((x) => x.co_art) },
				source: 'cloud'
			});
		} catch {}

		if (okCount === 0 && errors.length > 0) {
			return fail(400, { message: `No se pudo actualizar Profit: ${errors.slice(0, 3).join(' | ')}` });
		}

		return {
			success: true,
			message:
				errors.length > 0
					? `${okCount} artículo(s) actualizado(s) en Profit; ${errors.length} con error (${errors[0]}).`
					: `${okCount} artículo(s) actualizado(s) exitosamente en Profit Plus.`
		};
	}, 'authorize'),

	deleteSession: protectAction('inv_physical_admin', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		if (!hasPermission(profile, 'inv_physical_admin', 'delete')) {
			return fail(403, { message: 'No tienes permiso para eliminar jornadas de inventario.' });
		}

		const fd = await request.formData();
		const sessionId = String(fd.get('session_id') || '').trim();
		const password = String(fd.get('password') || '');

		if (!sessionId) return fail(400, { message: 'Jornada requerida.' });
		if (!password) return fail(400, { message: 'Debe ingresar su contraseña de confirmación.' });

		const email = (locals as any).session?.user?.email;
		if (!email) return fail(401, { message: 'Sesión no válida.' });
		const { error: authErr } = await (locals as any).supabase.auth.signInWithPassword({ email, password });
		if (authErr) return fail(401, { message: 'Contraseña de confirmación incorrecta.' });

		const supabaseAdmin = getSupabaseAdmin(fetch);
		const { data: existing, error: findErr } = await supabaseAdmin
			.from('inventory_sessions')
			.select('id, name, branch_id, co_alma, status')
			.eq('id', sessionId)
			.single();

		if (findErr || !existing) {
			return fail(404, { message: 'Jornada de inventario no encontrada.' });
		}

		const { error: delErr } = await supabaseAdmin
			.from('inventory_sessions')
			.delete()
			.eq('id', sessionId);

		if (delErr) {
			return fail(500, { message: delErr.message || 'No se pudo eliminar la jornada.' });
		}

		try {
			await logAction({
				uid: profile?.id ?? null,
				user_email: profile?.email ?? 'system',
				action: 'DELETE',
				module: 'TOMA_FISICA_ADMIN',
				record_id: sessionId,
				branch_id: existing.branch_id,
				old_data: { name: existing.name, co_alma: existing.co_alma, status: existing.status },
				source: 'cloud'
			});
		} catch {}

		return {
			success: true,
			message: `Jornada "${existing.name}" eliminada permanentemente.`
		};
	}, 'delete')
};

