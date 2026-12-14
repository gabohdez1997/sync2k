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

	const ajueNumParam = (url.searchParams.get('ajue_num') || '').trim();
	const canCreate = hasPermission(profile, 'inv_adjustments', 'create');
	const canUpdate = hasPermission(profile, 'inv_adjustments', 'update');
	const canRead = hasPermission(profile, 'inv_adjustments', 'read');

	const canAccess = ajueNumParam ? canUpdate : canCreate;
	if (!canAccess) {
		if (canRead) {
			throw redirect(303, '/dashboard/warehouse/adjustments');
		}
		throw error(403, {
			message: `No tienes permiso para ${ajueNumParam ? 'editar' : 'crear'} ajustes de inventario.`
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

	let warehouses: any[] = [];
	let tiposAjuste: any[] = [];
	let lineas: any[] = [];
	let categorias: any[] = [];
	let editingAdjustment: any = null;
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

			const [almaRes, tiposRes, lineasRes, catsRes, tasaRes] = await Promise.all([
				agentClient.request<any>(`/catalogos/almacenes?sede=${encodeURIComponent(selectedBranch.id)}`).catch(() => ({ data: [] })),
				agentClient.request<any>(`/ajustes/tipos?sede=${encodeURIComponent(selectedBranch.id)}`).catch(() => ({ data: [] })),
				agentClient.request<any>('/catalogos/lineas').catch(() => ({ data: [] })),
				agentClient.request<any>('/catalogos/categorias').catch(() => ({ data: [] })),
				agentClient.request<any>(`/catalogos/tasa?sede=${encodeURIComponent(selectedBranch.id)}`).catch(() => null)
			]);

			const rawAlmas = (almaRes as any).data || (almaRes as any).items || (Array.isArray(almaRes) ? almaRes : []);
			const branchAlmas = rawAlmas.filter((a: any) => {
				const co_sucu = a.co_sucu || a.co_sucur || a.sede_id || a.co_sede;
				if (!co_sucu) return true;
				if (co_sucu === selectedBranch.id) return true;
				if (Array.isArray(selectedBranch.profit_branch_codes)) {
					return selectedBranch.profit_branch_codes.some(
						(c: any) => String(typeof c === 'string' ? c : c.code).trim() === String(co_sucu).trim()
					);
				}
				return true;
			});

			warehouses = filterAllowedWarehouses(profile, branchAlmas);

			tiposAjuste = (tiposRes as any).data || [];
			if (tiposAjuste.length === 0) {
				tiposAjuste = [
					{ co_tipo: '01', des_tipo: 'Entrada', tipo_trans: '0' },
					{ co_tipo: '02', des_tipo: 'Salida', tipo_trans: '1' }
				];
			}

			lineas = (lineasRes as any).data || (lineasRes as any).items || (Array.isArray(lineasRes) ? lineasRes : []);
			categorias = (catsRes as any).data || (catsRes as any).items || (Array.isArray(catsRes) ? catsRes : []);
			const tasaAny = tasaRes as any;
			const resolvedTasa = Number(tasaAny?.tasa || tasaAny?.data?.tasa || 0);
			if (resolvedTasa > 0) tasaBcv = resolvedTasa;

			if (ajueNumParam) {
				try {
					const detailRes = await agentClient.request<any>(
						`/ajustes/${encodeURIComponent(ajueNumParam)}?sede=${encodeURIComponent(selectedBranch.id)}`
					);
					if (detailRes?.success && detailRes?.data && !detailRes.data.anulado) {
						editingAdjustment = detailRes.data;
					}
				} catch (editErr) {
					console.error('[AJUSTES NEW] Error cargando ajuste para editar:', editErr);
				}
			}
		} catch (e) {
			console.error('[AJUSTES NEW] Error cargando catálogos:', e);
		}
	}

	if (ajueNumParam && editingAdjustment && !hasPermission(profile, 'inv_adjustments', 'others')) {
		const userCode = String(profile?.profit_user || '').trim().toUpperCase();
		const docUser = String(editingAdjustment.co_us_in || '').trim().toUpperCase();
		if (!userCode || docUser !== userCode) {
			throw error(403, {
				message: 'No tienes permiso para editar ajustes de otros usuarios.'
			});
		}
	}

	return {
		title: editingAdjustment
			? `Editar Ajuste ${editingAdjustment.ajue_num}`
			: 'Nuevo Ajuste de Inventario',
		branches: allowedBranches,
		selectedBranchId: selectedBranch?.id || selectedBranchId,
		warehouses,
		tiposAjuste,
		editingAdjustment,
		tasaBcv,
		canRead,
		context: {
			lineas,
			categorias,
			warehouses,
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
		const editingAjueNum = String(formData.get('editing_ajue_num') || '').trim();
		const isEdit = Boolean(editingAjueNum);

		const hasPerm = isEdit
			? hasPermission(profile, 'inv_adjustments', 'update')
			: hasPermission(profile, 'inv_adjustments', 'create');

		if (!hasPerm) {
			return fail(403, {
				error: `No tienes permiso para ${isEdit ? 'editar' : 'crear'} ajustes de inventario.`
			});
		}

		const branchId = String(formData.get('branch_id') || '').trim();
		const coMone = String(formData.get('co_mone') || 'USD').trim().toUpperCase();
		const motivo = String(formData.get('motivo') || '').trim();
		const itemsJson = String(formData.get('items') || '[]');

		if (!branchId) {
			return fail(400, { error: 'Debe seleccionar una sede.' });
		}
		if (!motivo) {
			return fail(400, { error: 'Debe indicar el motivo del ajuste de inventario.' });
		}

		let items: any[] = [];
		try {
			items = JSON.parse(itemsJson);
		} catch {
			return fail(400, { error: 'Formato inválido en los renglones del ajuste.' });
		}

		if (!Array.isArray(items) || items.length === 0) {
			return fail(400, { error: 'Debe agregar al menos un artículo al ajuste.' });
		}

		const renglones = items
			.map((it) => ({
				co_art: String(it.co_art || '').trim(),
				art_des: String(it.art_des || '').trim(),
				co_tipo: String(it.co_tipo || '01').trim(),
				co_alma: String(it.co_alma || '').trim(),
				co_uni: String(it.co_uni || 'UND').trim(),
				total_art: Number(it.total_art || 0),
				cost_unit: Number(it.cost_unit || 0)
			}))
			.filter((r) => r.co_art && r.co_alma && r.total_art > 0);

		if (renglones.length === 0) {
			return fail(400, {
				error: 'Todos los renglones deben tener artículo, almacén y cantidad mayor a cero.'
			});
		}

		const warehouseErr = assertWarehousesAllowed(
			profile,
			renglones.map((r) => r.co_alma)
		);
		if (warehouseErr) {
			return fail(403, { error: warehouseErr });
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
			co_mone: coMone === 'BS' ? 'BS' : 'USD',
			motivo: motivo.substring(0, 80),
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

			if (isEdit && !hasPermission(profile, 'inv_adjustments', 'others')) {
				const detailRes = await agentClient.request<any>(
					`/ajustes/${encodeURIComponent(editingAjueNum)}?sede=${encodeURIComponent(branch.id)}`
				);
				if (!detailRes?.success || !detailRes?.data) {
					return fail(404, { error: detailRes?.message || `No se encontró el ajuste ${editingAjueNum}.` });
				}
				const userCode = String(profile?.profit_user || '').trim().toUpperCase();
				const docUser = String(detailRes.data.co_us_in || '').trim().toUpperCase();
				if (!userCode || docUser !== userCode) {
					return fail(403, { error: 'No tienes permiso para editar ajustes de otros usuarios.' });
				}
			}

			const endpoint = isEdit
				? `/ajustes/${encodeURIComponent(editingAjueNum)}`
				: '/ajustes';
			const method = isEdit ? 'PUT' : 'POST';

			const res = (await agentClient.request<any>(endpoint, {
				method,
				body: JSON.stringify(payload)
			})) as any;

			if (!res?.success) {
				return fail(400, {
					error: res?.message || 'Error al registrar el ajuste en Profit Plus.'
				});
			}

			const recordNum = res?.ajue_num || editingAjueNum;
			try {
				await logAction({
					uid: profile?.id ?? null,
					user_email: profile?.email ?? 'system',
					action: isEdit ? 'UPDATE' : 'CREATE',
					module: 'AJUSTES_INVENTARIO',
					record_id: String(recordNum || ''),
					branch_id: branch.id,
					old_data: null,
					new_data: { ajue_num: recordNum, tipo: res?.tipo, motivo: payload.motivo, renglones_count: renglones.length },
					source: 'cloud'
				});
			} catch (auditErr) {
				console.error('[AJUSTES AUDIT ERROR]:', auditErr);
			}
		} catch (err: any) {
			return fail(500, {
				error: err?.message || 'Error de comunicación con el agente al guardar el ajuste.'
			});
		}

		if (hasPermission(profile, 'inv_adjustments', 'read')) {
			throw redirect(303, `/dashboard/warehouse/adjustments?branch_id=${encodeURIComponent(branch.id)}`);
		}
		return { success: true, created: true };
	}
};
