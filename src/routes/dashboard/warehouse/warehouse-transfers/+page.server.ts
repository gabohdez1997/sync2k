import type { PageServerLoad, Actions } from './$types';
import { protectLoad, protectAction } from '$lib/server/permissions';
import { AgentClient } from '$lib/server/agent';
import { hasPermission } from '$lib/server/auth';
import { logAction } from '$lib/server/audit';
import { getSupabaseAdmin } from '$lib/server/supabase';
import { assertWarehousesAllowed, filterAllowedWarehouses } from '$lib/server/warehousePermissions';
import { fail } from '@sveltejs/kit';

function isOwnedByProfile(coUsIn: any, profile: any): boolean {
	const userCode = String(profile?.profit_user || '').trim().toUpperCase();
	const docUser = String(coUsIn || '').trim().toUpperCase();
	return Boolean(userCode && docUser && userCode === docUser);
}

export const load: PageServerLoad = protectLoad('inv_warehouse_transfers', async ({ url, locals, fetch }) => {
	const profile = (locals as any).profile;

	const canCreate = hasPermission(profile, 'inv_warehouse_transfers', 'create');
	const canUpdate = hasPermission(profile, 'inv_warehouse_transfers', 'update');
	const canVoid = hasPermission(profile, 'inv_warehouse_transfers', 'void');
	const canDelete = hasPermission(profile, 'inv_warehouse_transfers', 'delete');
	const canSeeOthers = hasPermission(profile, 'inv_warehouse_transfers', 'others');
	const canAuthorize = hasPermission(profile, 'inv_warehouse_transfers', 'authorize');

	const allowedBranches = (profile?.allowed_branches || []).filter((b: any) => b?.agent_url);
	const defaultBranchId =
		(profile?.branch_id && allowedBranches.some((b: any) => b.id === profile.branch_id)
			? profile.branch_id
			: allowedBranches[0]?.id) || '';

	const selectedBranchId = url.searchParams.get('branch_id') || defaultBranchId;
	const selectedBranch =
		allowedBranches.find((b: any) => b.id === selectedBranchId) || allowedBranches[0];

	const page = Math.max(1, parseInt(url.searchParams.get('page') || '1', 10) || 1);
	const limit = 20;
	const search = (url.searchParams.get('search') || '').trim();
	const estado = (url.searchParams.get('estado') || 'ALL').trim().toUpperCase();
	const fechaDesde = (url.searchParams.get('fecha_desde') || '').trim();
	const fechaHasta = (url.searchParams.get('fecha_hasta') || '').trim();

	let transfers: any[] = [];
	let warehouses: any[] = [];
	let pagination = { total: 0, page, limit, totalPages: 0 };
	let metrics = { total: 0, pendientes: 0, confirmados: 0, anulados: 0 };
	let errorMsg: string | null = null;

	if (!selectedBranch || !selectedBranch.agent_url) {
		errorMsg = 'No hay una sucursal activa con agente configurado.';
	} else if (!canSeeOthers && !profile?.profit_user?.trim()) {
		transfers = [];
		errorMsg = 'Tu perfil no tiene asociado un código de Usuario de Profit Plus. No puedes visualizar traslados propios ni ajenos.';
	} else {
		try {
			const agentClient = new AgentClient(
				{
					slug: selectedBranch.id,
					agent_url: selectedBranch.agent_url,
					agent_api_key: selectedBranch.agent_token
				},
				profile,
				fetch
			);

			const params = new URLSearchParams();
			params.set('sede', selectedBranch.id);
			params.set('page', String(page));
			params.set('limit', String(limit));
			params.set('estado', estado);
			if (search) params.set('search', search);
			if (fechaDesde) params.set('fecha_desde', fechaDesde);
			if (fechaHasta) params.set('fecha_hasta', fechaHasta);
			if (!canSeeOthers && profile?.profit_user?.trim()) {
				params.set('co_us_in', String(profile.profit_user).trim().toUpperCase());
			}

			const [res, almaRes] = (await Promise.all([
				agentClient.request<any>(`/traslados-almacen?${params.toString()}`),
				agentClient
					.request<any>(`/traslados-almacen/almacenes?sede=${encodeURIComponent(selectedBranch.id)}`)
					.catch(() => ({ data: [] }))
			])) as [any, any];

			if (Array.isArray(almaRes?.data)) {
				warehouses = filterAllowedWarehouses(profile, almaRes.data);
			}

			if (res?.success) {
				const rawTransfers = res.data || [];
				let usersMap: Record<string, string> = {};
				try {
					const supabaseAdmin = getSupabaseAdmin(fetch);
					const { data: profilesData } = await supabaseAdmin
						.from('profiles')
						.select('profit_user, full_name');
					if (profilesData) {
						profilesData.forEach((p: any) => {
							if (p.profit_user && p.full_name) {
								usersMap[String(p.profit_user).trim().toLowerCase()] = String(p.full_name).trim();
							}
						});
					}
				} catch (profilesErr) {
					console.warn('[TRASLADOS ALMACEN PROFILES MAP WARN]:', profilesErr);
				}

				transfers = rawTransfers.map((tr: any) => {
					const code = String(tr.co_us_in || '').trim().toLowerCase();
					return {
						...tr,
						user_name: usersMap[code] || tr.co_us_in || ''
					};
				});

				pagination = {
					total: Number(res.total_items || 0),
					page: Number(res.page || page),
					limit: Number(res.limit || limit),
					totalPages: Number(res.total_pages || 0)
				};
				if (res.metrics) metrics = res.metrics;
			} else {
				errorMsg = res?.message || 'Error consultando traslados entre almacenes.';
			}
		} catch (err: any) {
			console.error('[TRASLADOS ALMACEN LOAD ERROR]:', err);
			errorMsg = err?.message || 'Error conectando con el agente de la sucursal.';
		}
	}

	return {
		title: 'Traslados entre Almacenes',
		branches: allowedBranches,
		selectedBranchId: selectedBranch?.id || selectedBranchId,
		transfers,
		warehouses,
		pagination,
		metrics,
		filters: { search, estado, fechaDesde, fechaHasta },
		error: errorMsg,
		canCreate,
		canUpdate,
		canVoid,
		canDelete,
		canSeeOthers,
		canAuthorize,
		userProfitCode: profile?.profit_user || ''
	};
});

export const actions: Actions = {
	getDetail: protectAction('inv_warehouse_transfers', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		const canSeeOthers = hasPermission(profile, 'inv_warehouse_transfers', 'others');
		const formData = await request.formData();
		const branchId = String(formData.get('branch_id') || '').trim();
		const trasNum = String(formData.get('tras_num') || '').trim();

		if (!trasNum) return fail(400, { message: 'Número de traslado requerido.' });

		const branch = (profile?.allowed_branches || []).find((b: any) => b.id === branchId);
		if (!branch || !branch.agent_url) {
			return fail(400, { message: 'Sucursal no válida o sin agente configurado.' });
		}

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
				`/traslados-almacen/${encodeURIComponent(trasNum)}?sede=${encodeURIComponent(branch.id)}`
			)) as any;

			if (!res?.success || !res?.data) {
				return fail(404, { message: res?.message || `No se encontró el traslado ${trasNum}.` });
			}

			if (!canSeeOthers && !isOwnedByProfile(res.data?.co_us_in, profile)) {
				return fail(403, { message: 'No tienes permiso para ver traslados de otros usuarios.' });
			}

			return { success: true, detail: res.data };
		} catch (err: any) {
			return fail(500, { message: err?.message || 'Error consultando detalle del traslado.' });
		}
	}),

	confirmTransfer: protectAction('inv_warehouse_transfers', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		if (!hasPermission(profile, 'inv_warehouse_transfers', 'authorize')) {
			return fail(403, { message: 'No tienes permiso para AUTORIZAR traslados entre almacenes.' });
		}

		const formData = await request.formData();
		const branchId = String(formData.get('branch_id') || '').trim();
		const trasNum = String(formData.get('tras_num') || '').trim();
		const almDest = String(formData.get('alm_dest') || '').trim();
		const password = String(formData.get('password') || '');
		const rawSelectedItems = formData.get('selected_items');
		const rawUnselectedAction = String(formData.get('unselected_action') || 'keep_pending').trim().toLowerCase();
		const unselectedAction = rawUnselectedAction === 'return_origin' ? 'return_origin' : 'keep_pending';

		if (!trasNum) return fail(400, { message: 'Número de traslado requerido.' });
		if (!almDest) {
			return fail(400, { message: 'Debe seleccionar el almacén de destino para confirmar el traslado.' });
		}
		const warehouseErr = assertWarehousesAllowed(profile, [almDest]);
		if (warehouseErr) {
			return fail(403, { message: warehouseErr });
		}
		if (!password) {
			return fail(400, { message: 'La contraseña es requerida para autorizar el traslado.' });
		}

		let parsedItems: Array<{ reng_num: number; co_art: string; confirm_qty: number }> | undefined;
		if (rawSelectedItems !== null && String(rawSelectedItems).trim() !== '') {
			try {
				const rawArr = JSON.parse(String(rawSelectedItems));
				if (!Array.isArray(rawArr)) {
					return fail(400, { message: 'Formato inválido en la selección de artículos.' });
				}
				parsedItems = rawArr
					.map((it: any) => ({
						reng_num: parseInt(String(it?.reng_num ?? ''), 10),
						co_art: String(it?.co_art || '').trim(),
						confirm_qty: Number(it?.confirm_qty ?? it?.total_art ?? 0)
					}))
					.filter((it) => Number.isInteger(it.reng_num) && it.reng_num > 0 && Number.isFinite(it.confirm_qty) && it.confirm_qty > 0);
				if (parsedItems.length === 0) {
					return fail(400, { message: 'Debe seleccionar al menos un artículo con cantidad mayor a cero para confirmar.' });
				}
			} catch {
				return fail(400, { message: 'No se pudo interpretar la selección de artículos a confirmar.' });
			}
		}

		const email = (locals as any).session?.user?.email;
		if (!email) {
			return fail(401, { message: 'Sesión no válida.' });
		}

		const { error: authErr } = await (locals as any).supabase.auth.signInWithPassword({ email, password });
		if (authErr) {
			return fail(401, { message: 'Contraseña de confirmación incorrecta.' });
		}

		const branch = (profile?.allowed_branches || []).find((b: any) => b.id === branchId);
		if (!branch || !branch.agent_url) {
			return fail(400, { message: 'Sucursal no válida o sin agente configurado.' });
		}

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

			const payload: Record<string, any> = {
				branch_id: branch.id,
				alm_dest: almDest,
				profit_user: profile?.profit_user || 'PROFIT',
				unselected_action: unselectedAction
			};
			if (parsedItems) {
				payload.items = parsedItems;
			}

			const res = (await agentClient.request<any>(
				`/traslados-almacen/${encodeURIComponent(trasNum)}/confirmar`,
				{
					method: 'POST',
					body: JSON.stringify(payload)
				}
			)) as any;

			if (!res?.success) {
				return fail(400, { message: res?.message || `No se pudo autorizar el traslado ${trasNum}.` });
			}

			try {
				await logAction({
					uid: profile?.id ?? null,
					user_email: profile?.email ?? 'system',
					action: 'UPDATE',
					module: 'TRASLADOS_ALMACEN',
					record_id: trasNum,
					branch_id: branch.id,
					old_data: { tras_num: trasNum, confirma: false },
					new_data: {
						tras_num: trasNum,
						alm_dest: almDest,
						confirma: true,
						action_type: 'AUTHORIZE',
						confirmed_count: res?.confirmed_count ?? null,
						remaining_count: res?.remaining_count ?? 0,
						remainder_tras_num: res?.remainder_tras_num ?? null,
						unselected_action: res?.unselected_action ?? null
					},
					source: 'cloud'
				});
			} catch (auditErr) {
				console.error('[TRASLADOS ALMACEN AUDIT CONFIRM ERROR]:', auditErr);
			}

			return {
				success: true,
				message: res?.message || `Traslado ${trasNum} autorizado exitosamente.`,
				remainder_tras_num: res?.remainder_tras_num || null
			};
		} catch (err: any) {
			return fail(500, { message: err?.message || `Error al autorizar el traslado ${trasNum}.` });
		}
	}, 'authorize'),

	reverseTransfer: protectAction('inv_warehouse_transfers', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		if (!hasPermission(profile, 'inv_warehouse_transfers', 'authorize')) {
			return fail(403, { message: 'No tienes permiso para REVERSAR autorizaciones de traslados.' });
		}

		const formData = await request.formData();
		const branchId = String(formData.get('branch_id') || '').trim();
		const trasNum = String(formData.get('tras_num') || '').trim();
		const password = String(formData.get('password') || '');

		if (!trasNum) return fail(400, { message: 'Número de traslado requerido.' });
		if (!password) {
			return fail(400, { message: 'La contraseña es requerida para reversar la confirmación.' });
		}

		const email = (locals as any).session?.user?.email;
		if (!email) {
			return fail(401, { message: 'Sesión no válida.' });
		}

		const { error: authErr } = await (locals as any).supabase.auth.signInWithPassword({ email, password });
		if (authErr) {
			return fail(401, { message: 'Contraseña de confirmación incorrecta.' });
		}

		const branch = (profile?.allowed_branches || []).find((b: any) => b.id === branchId);
		if (!branch || !branch.agent_url) {
			return fail(400, { message: 'Sucursal no válida o sin agente configurado.' });
		}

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
				`/traslados-almacen/${encodeURIComponent(trasNum)}/reversar`,
				{
					method: 'POST',
					body: JSON.stringify({
						branch_id: branch.id,
						profit_user: profile?.profit_user || 'PROFIT'
					})
				}
			)) as any;

			if (!res?.success) {
				return fail(400, { message: res?.message || `No se pudo reversar el traslado ${trasNum}.` });
			}

			try {
				await logAction({
					uid: profile?.id ?? null,
					user_email: email || profile?.email || 'system',
					action: 'UPDATE',
					module: 'TRASLADOS_ALMACEN',
					record_id: trasNum,
					branch_id: branch.id,
					old_data: { tras_num: trasNum, confirma: true },
					new_data: { tras_num: trasNum, confirma: false, action_type: 'REVERSE_AUTHORIZE' },
					source: 'cloud'
				});
			} catch (auditErr) {
				console.error('[TRASLADOS ALMACEN AUDIT REVERSE ERROR]:', auditErr);
			}

			return {
				success: true,
				message: res?.message || `Traslado ${trasNum} reversado a En Tránsito.`
			};
		} catch (err: any) {
			return fail(500, { message: err?.message || `Error al reversar el traslado ${trasNum}.` });
		}
	}, 'authorize'),

	voidTransfer: protectAction('inv_warehouse_transfers', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		if (!hasPermission(profile, 'inv_warehouse_transfers', 'void')) {
			return fail(403, { message: 'No tienes permiso para ANULAR traslados entre almacenes.' });
		}
		const canSeeOthers = hasPermission(profile, 'inv_warehouse_transfers', 'others');

		const formData = await request.formData();
		const branchId = String(formData.get('branch_id') || '').trim();
		const trasNum = String(formData.get('tras_num') || '').trim();

		if (!trasNum) return fail(400, { message: 'Número de traslado requerido.' });

		const branch = (profile?.allowed_branches || []).find((b: any) => b.id === branchId);
		if (!branch || !branch.agent_url) {
			return fail(400, { message: 'Sucursal no válida o sin agente configurado.' });
		}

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

			if (!canSeeOthers) {
				const detailRes = (await agentClient.request<any>(
					`/traslados-almacen/${encodeURIComponent(trasNum)}?sede=${encodeURIComponent(branch.id)}`
				)) as any;
				if (!detailRes?.success || !detailRes?.data) {
					return fail(404, { message: detailRes?.message || `No se encontró el traslado ${trasNum}.` });
				}
				if (!isOwnedByProfile(detailRes.data?.co_us_in, profile)) {
					return fail(403, { message: 'No tienes permiso para anular traslados de otros usuarios.' });
				}
			}

			const res = (await agentClient.request<any>(
				`/traslados-almacen/${encodeURIComponent(trasNum)}/anular`,
				{
					method: 'POST',
					body: JSON.stringify({
						branch_id: branch.id,
						profit_user: profile?.profit_user || 'PROFIT'
					})
				}
			)) as any;

			if (!res?.success) {
				return fail(400, { message: res?.message || `No se pudo anular el traslado ${trasNum}.` });
			}

			try {
				await logAction({
					uid: profile?.id ?? null,
					user_email: profile?.email ?? 'system',
					action: 'DELETE',
					module: 'TRASLADOS_ALMACEN',
					record_id: trasNum,
					branch_id: branch.id,
					old_data: { tras_num: trasNum, anulado: false },
					new_data: { tras_num: trasNum, anulado: true, action_type: 'VOID' },
					source: 'cloud'
				});
			} catch (auditErr) {
				console.error('[TRASLADOS ALMACEN AUDIT VOID ERROR]:', auditErr);
			}

			return {
				success: true,
				message: res?.message || `Traslado ${trasNum} anulado exitosamente.`
			};
		} catch (err: any) {
			return fail(500, { message: err?.message || `Error al anular traslado ${trasNum}.` });
		}
	}, 'void'),

	deleteTransfer: protectAction('inv_warehouse_transfers', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		if (!hasPermission(profile, 'inv_warehouse_transfers', 'delete')) {
			return fail(403, { message: 'No tienes permiso para ELIMINAR traslados entre almacenes.' });
		}
		const canSeeOthers = hasPermission(profile, 'inv_warehouse_transfers', 'others');

		const formData = await request.formData();
		const branchId = String(formData.get('branch_id') || '').trim();
		const trasNum = String(formData.get('tras_num') || '').trim();
		const password = String(formData.get('password') || '');

		if (!trasNum) return fail(400, { message: 'Número de traslado requerido.' });
		if (!branchId) return fail(400, { message: 'Sucursal requerida.' });
		if (!password) {
			return fail(400, { message: 'La contraseña es requerida para confirmar la eliminación.' });
		}

		const email = (locals as any).session?.user?.email;
		if (!email) {
			return fail(401, { message: 'Sesión no válida.' });
		}

		const { error: authErr } = await (locals as any).supabase.auth.signInWithPassword({ email, password });
		if (authErr) {
			return fail(401, { message: 'Contraseña de confirmación incorrecta.' });
		}

		const branch = (profile?.allowed_branches || []).find((b: any) => b.id === branchId);
		if (!branch || !branch.agent_url) {
			return fail(400, { message: 'Sucursal no válida o sin agente configurado.' });
		}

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

			let existing: any = null;
			try {
				const detailRes = (await agentClient.request<any>(
					`/traslados-almacen/${encodeURIComponent(trasNum)}?sede=${encodeURIComponent(branch.id)}`
				)) as any;
				if (detailRes?.success && detailRes?.data) {
					existing = detailRes.data;
				}
			} catch (e) {
				console.warn('[TRASLADOS ALMACEN DELETE] Error verificando detalle previo:', e);
			}

			if (!canSeeOthers) {
				if (!existing) {
					return fail(404, { message: `No se encontró el traslado ${trasNum}.` });
				}
				if (!isOwnedByProfile(existing.co_us_in, profile)) {
					return fail(403, { message: 'No tienes permiso para eliminar traslados de otros usuarios.' });
				}
			}

			const profitUserParam = encodeURIComponent(String(profile?.profit_user || 'PROFIT').trim());
			const res = (await agentClient.request<any>(
				`/traslados-almacen/${encodeURIComponent(trasNum)}?sede=${encodeURIComponent(branch.id)}&profit_user=${profitUserParam}`,
				{ method: 'DELETE' }
			)) as any;

			if (!res?.success) {
				return fail(400, { message: res?.message || `No se pudo eliminar el traslado ${trasNum}.` });
			}

			try {
				await logAction({
					uid: profile?.id ?? null,
					user_email: email || profile?.email || 'system',
					action: 'DELETE',
					module: 'TRASLADOS_ALMACEN',
					record_id: trasNum,
					branch_id: branch.id,
					old_data: existing || { tras_num: trasNum },
					new_data: { deleted: true },
					source: 'cloud'
				});
			} catch (auditErr) {
				console.error('[TRASLADOS ALMACEN AUDIT DELETE ERROR]:', auditErr);
			}

			return {
				success: true,
				message: res?.message || `Traslado ${trasNum} eliminado permanentemente.`
			};
		} catch (err: any) {
			return fail(500, { message: err?.message || `Error al eliminar traslado ${trasNum}.` });
		}
	}, 'delete')
};
