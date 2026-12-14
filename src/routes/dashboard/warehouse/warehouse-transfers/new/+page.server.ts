import type { PageServerLoad, Actions } from './$types';
import { AgentClient } from '$lib/server/agent';
import { hasPermission } from '$lib/server/auth';
import { logAction } from '$lib/server/audit';
import { assertWarehousesAllowed, filterAllowedWarehouses } from '$lib/server/warehousePermissions';
import { error, fail, redirect } from '@sveltejs/kit';

export const load: PageServerLoad = async ({ url, locals, fetch }) => {
	const profile = (locals as any).profile;
	if (!profile) {
		throw redirect(303, '/');
	}

	const trasNumParam = (url.searchParams.get('tras_num') || '').trim();
	const canCreate = hasPermission(profile, 'inv_warehouse_transfers', 'create');
	const canUpdate = hasPermission(profile, 'inv_warehouse_transfers', 'update');
	const canRead = hasPermission(profile, 'inv_warehouse_transfers', 'read');

	const canAccess = trasNumParam ? canUpdate : canCreate;
	if (!canAccess) {
		if (canRead) {
			throw redirect(303, '/dashboard/warehouse/warehouse-transfers');
		}
		throw error(403, {
			message: `No tienes permiso para ${trasNumParam ? 'editar' : 'crear'} traslados entre almacenes.`
		});
	}

	const allowedBranches = (profile?.allowed_branches || []).filter((b: any) => b?.agent_url);
	const defaultBranchId =
		(profile?.branch_id && allowedBranches.some((b: any) => b.id === profile.branch_id)
			? profile.branch_id
			: allowedBranches[0]?.id) || '';

	const selectedBranchId = url.searchParams.get('branch_id') || defaultBranchId;
	const selectedBranch =
		allowedBranches.find((b: any) => b.id === selectedBranchId) || allowedBranches[0];

	let originWarehouses: any[] = [];
	let destinationWarehouses: any[] = [];
	let temporalWarehouse: any = { co_alma: '999', des_alma: 'TEMPORAL' };
	let lineas: any[] = [];
	let categorias: any[] = [];
	let editingTransfer: any = null;
	let tasaBcv = 1;

	const profileWarehouses: string[] = profile?.allowed_warehouses || [];
	const isAdmin =
		profileWarehouses.length === 0 ||
		profile?.role === 'admin' ||
		(Array.isArray(profile?.roles) && profile.roles.includes('admin'));

	if (selectedBranch && selectedBranch.agent_url) {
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

			const [almaRes, lineasRes, catsRes, tasaRes] = await Promise.all([
				agentClient.request<any>(`/traslados-almacen/almacenes?sede=${encodeURIComponent(selectedBranch.id)}`).catch(() => ({ data: [] })),
				agentClient.request<any>('/catalogos/lineas').catch(() => ({ data: [] })),
				agentClient.request<any>('/catalogos/categorias').catch(() => ({ data: [] })),
				agentClient.request<any>(`/catalogos/tasa?sede=${encodeURIComponent(selectedBranch.id)}`).catch(() => null)
			]);

			const almaAny = almaRes as any;
			const rawNormal = Array.isArray(almaAny?.data) ? almaAny.data : [];
			if (almaAny?.temporal) {
				temporalWarehouse = almaAny.temporal;
			}

			const allowedNormal = filterAllowedWarehouses(profile, rawNormal);
			destinationWarehouses = allowedNormal;
			originWarehouses = allowedNormal;

			lineas = (lineasRes as any).data || (lineasRes as any).items || (Array.isArray(lineasRes) ? lineasRes : []);
			categorias = (catsRes as any).data || (catsRes as any).items || (Array.isArray(catsRes) ? catsRes : []);
			const tasaAny = tasaRes as any;
			const resolvedTasa = Number(tasaAny?.tasa || tasaAny?.data?.tasa || 0);
			if (resolvedTasa > 0) tasaBcv = resolvedTasa;

			if (trasNumParam) {
				try {
					const detailRes = (await agentClient.request<any>(
						`/traslados-almacen/${encodeURIComponent(trasNumParam)}?sede=${encodeURIComponent(selectedBranch.id)}`
					)) as any;
					if (detailRes?.success && detailRes?.data && !detailRes.data.anulado && !detailRes.data.confirma) {
						editingTransfer = detailRes.data;
					}
				} catch (editErr) {
					console.error('[TRASLADOS ALMACEN NEW] Error cargando traslado para editar:', editErr);
				}
			}
		} catch (e) {
			console.error('[TRASLADOS ALMACEN NEW] Error cargando catálogos:', e);
		}
	}

	if (trasNumParam && editingTransfer && !hasPermission(profile, 'inv_warehouse_transfers', 'others')) {
		const userCode = String(profile?.profit_user || '').trim().toUpperCase();
		const docUser = String(editingTransfer.co_us_in || '').trim().toUpperCase();
		if (!userCode || docUser !== userCode) {
			throw error(403, {
				message: 'No tienes permiso para editar traslados de otros usuarios.'
			});
		}
	}

	return {
		title: editingTransfer
			? `Editar Traslado ${editingTransfer.tras_num}`
			: 'Nuevo Traslado entre Almacenes',
		branches: allowedBranches,
		selectedBranchId: selectedBranch?.id || selectedBranchId,
		originWarehouses,
		destinationWarehouses,
		temporalWarehouse,
		editingTransfer,
		tasaBcv,
		canRead,
		context: {
			lineas,
			categorias,
			warehouses: originWarehouses,
			allowedWarehouses: profileWarehouses,
			isAdmin
		}
	};
};

export const actions: Actions = {
	default: async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		if (!profile) {
			throw redirect(303, '/');
		}

		const formData = await request.formData();
		const editingTrasNum = String(formData.get('editing_tras_num') || '').trim();
		const isEdit = Boolean(editingTrasNum);

		const hasPerm = isEdit
			? hasPermission(profile, 'inv_warehouse_transfers', 'update')
			: hasPermission(profile, 'inv_warehouse_transfers', 'create');

		if (!hasPerm) {
			return fail(403, {
				error: `No tienes permiso para ${isEdit ? 'editar' : 'crear'} traslados entre almacenes.`
			});
		}

		const branchId = String(formData.get('branch_id') || '').trim();
		const almOrig = String(formData.get('alm_orig') || '').trim();
		const coMone = String(formData.get('co_mone') || 'USD').trim().toUpperCase();
		const motivoGlo = String(formData.get('motivo_glo') || '').trim();
		const itemsJson = String(formData.get('items') || '[]');

		if (!branchId) {
			return fail(400, { error: 'Debe seleccionar una sede.' });
		}
		if (!almOrig) {
			return fail(400, { error: 'Debe seleccionar el almacén de origen.' });
		}
		const warehouseErr = assertWarehousesAllowed(profile, [almOrig]);
		if (warehouseErr) {
			return fail(403, { error: warehouseErr });
		}
		if (!motivoGlo) {
			return fail(400, { error: 'Debe indicar el motivo del traslado.' });
		}

		let items: any[] = [];
		try {
			items = JSON.parse(itemsJson);
		} catch {
			return fail(400, { error: 'Formato inválido en los artículos del traslado.' });
		}

		if (!Array.isArray(items) || items.length === 0) {
			return fail(400, { error: 'Debe agregar al menos un artículo al traslado.' });
		}

		const renglones = items
			.map((it) => ({
				co_art: String(it.co_art || '').trim(),
				art_des: String(it.art_des || '').trim(),
				co_uni: String(it.co_uni || '01').trim(),
				total_art: Number(it.total_art || 0),
				cost_unit: Number(it.cost_unit || 0)
			}))
			.filter((r) => r.co_art && r.total_art > 0);

		if (renglones.length === 0) {
			return fail(400, {
				error: 'Todos los artículos deben tener cantidad mayor a cero.'
			});
		}

		const branch = (profile?.allowed_branches || []).find((b: any) => b.id === branchId);
		if (!branch || !branch.agent_url) {
			return fail(400, { error: 'La sucursal seleccionada no tiene un agente configurado.' });
		}

		let coSucuIn = '01';
		if (Array.isArray(branch.profit_branch_codes) && branch.profit_branch_codes.length > 0) {
			const def = branch.profit_branch_codes.find((c: any) => c?.is_default || c?.isDefault);
			const chosen = def || branch.profit_branch_codes[0];
			coSucuIn = String(typeof chosen === 'object' ? chosen.code || '01' : chosen).trim();
		}

		const payload = {
			branch_id: branch.id,
			alm_orig: almOrig,
			co_mone: coMone === 'BS' ? 'BS' : 'USD',
			motivo_glo: motivoGlo.substring(0, 80),
			profit_user: profile?.profit_user || 'PROFIT',
			co_sucu_in: coSucuIn,
			renglones
		};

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

			if (isEdit && !hasPermission(profile, 'inv_warehouse_transfers', 'others')) {
				const detailRes = (await agentClient.request<any>(
					`/traslados-almacen/${encodeURIComponent(editingTrasNum)}?sede=${encodeURIComponent(branch.id)}`
				)) as any;
				if (!detailRes?.success || !detailRes?.data) {
					return fail(404, { error: detailRes?.message || `No se encontró el traslado ${editingTrasNum}.` });
				}
				const userCode = String(profile?.profit_user || '').trim().toUpperCase();
				const docUser = String(detailRes.data.co_us_in || '').trim().toUpperCase();
				if (!userCode || docUser !== userCode) {
					return fail(403, { error: 'No tienes permiso para editar traslados de otros usuarios.' });
				}
			}

			const endpoint = isEdit
				? `/traslados-almacen/${encodeURIComponent(editingTrasNum)}`
				: '/traslados-almacen';
			const method = isEdit ? 'PUT' : 'POST';

			const res = (await agentClient.request<any>(endpoint, {
				method,
				body: JSON.stringify(payload)
			})) as any;

			if (!res?.success) {
				return fail(400, {
					error: res?.message || 'Error al registrar el traslado en Profit Plus.'
				});
			}

			const recordNum = res?.tras_num || editingTrasNum;
			try {
				await logAction({
					uid: profile?.id ?? null,
					user_email: profile?.email ?? 'system',
					action: isEdit ? 'UPDATE' : 'CREATE',
					module: 'TRASLADOS_ALMACEN',
					record_id: String(recordNum || ''),
					branch_id: branch.id,
					old_data: null,
					new_data: {
						tras_num: recordNum,
						alm_orig: almOrig,
						alm_tmp: '999',
						motivo_glo: payload.motivo_glo,
						renglones_count: renglones.length
					},
					source: 'cloud'
				});
			} catch (auditErr) {
				console.error('[TRASLADOS ALMACEN AUDIT ERROR]:', auditErr);
			}
		} catch (err: any) {
			return fail(500, {
				error: err?.message || 'Error de comunicación con el agente al guardar el traslado.'
			});
		}

		if (hasPermission(profile, 'inv_warehouse_transfers', 'read')) {
			throw redirect(303, `/dashboard/warehouse/warehouse-transfers?branch_id=${encodeURIComponent(branch.id)}`);
		}
		return { success: true };
	}
};
