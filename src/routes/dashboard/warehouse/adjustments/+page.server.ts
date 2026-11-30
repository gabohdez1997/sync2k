import type { PageServerLoad, Actions } from './$types';
import { protectLoad, protectAction } from '$lib/server/permissions';
import { AgentClient } from '$lib/server/agent';
import { hasPermission } from '$lib/server/auth';
import { logAction } from '$lib/server/audit';
import { getSupabaseAdmin } from '$lib/server/supabase';
import { fail } from '@sveltejs/kit';

function isOwnedByProfile(coUsIn: any, profile: any): boolean {
	const userCode = String(profile?.profit_user || '').trim().toUpperCase();
	const docUser = String(coUsIn || '').trim().toUpperCase();
	return Boolean(userCode && docUser && userCode === docUser);
}

export const load: PageServerLoad = protectLoad('inv_adjustments', async ({ url, locals, fetch }) => {
	const profile = (locals as any).profile;

	const canCreate = hasPermission(profile, 'inv_adjustments', 'create');
	const canUpdate = hasPermission(profile, 'inv_adjustments', 'update');
	const canVoid = hasPermission(profile, 'inv_adjustments', 'void');
	const canDelete = hasPermission(profile, 'inv_adjustments', 'delete');
	const canSeeOthers = hasPermission(profile, 'inv_adjustments', 'others');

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
	const tipo = (url.searchParams.get('tipo') || 'ALL').trim().toUpperCase();
	const estatus = (url.searchParams.get('estatus') || 'all').trim().toLowerCase();
	const fechaDesde = (url.searchParams.get('fecha_desde') || '').trim();
	const fechaHasta = (url.searchParams.get('fecha_hasta') || '').trim();

	let adjustments: any[] = [];
	let pagination = { total: 0, page, limit, totalPages: 0 };
	let metrics = { total: 0, entradas: 0, salidas: 0, mixtos: 0, salidas_mixtos: 0, anulados: 0 };
	let errorMsg: string | null = null;

	if (!selectedBranch || !selectedBranch.agent_url) {
		errorMsg = 'No hay una sucursal activa con agente configurado.';
	} else if (!canSeeOthers && !profile?.profit_user?.trim()) {
		adjustments = [];
		errorMsg = 'Tu perfil no tiene asociado un código de Usuario de Profit Plus. No puedes visualizar ajustes propios ni ajenos.';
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
			params.set('tipo', tipo);
			params.set('estatus', estatus);
			if (search) params.set('search', search);
			if (fechaDesde) params.set('fecha_desde', fechaDesde);
			if (fechaHasta) params.set('fecha_hasta', fechaHasta);
			if (!canSeeOthers && profile?.profit_user?.trim()) {
				params.set('co_us_in', String(profile.profit_user).trim().toUpperCase());
			}

			const res = (await agentClient.request<any>(`/ajustes?${params.toString()}`)) as any;
			if (res?.success) {
				const rawAdjustments = res.data || [];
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
					console.warn('[AJUSTES PROFILES MAP WARN]:', profilesErr);
				}

				adjustments = rawAdjustments.map((adj: any) => {
					const code = String(adj.co_us_in || '').trim().toLowerCase();
					return {
						...adj,
						user_name: usersMap[code] || adj.co_us_in || ''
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
				errorMsg = res?.message || 'Error consultando ajustes de inventario.';
			}
		} catch (err: any) {
			console.error('[AJUSTES LOAD ERROR]:', err);
			errorMsg = err?.message || 'Error conectando con el agente de la sucursal.';
		}
	}

	return {
		title: 'Ajustes de Inventario',
		branches: allowedBranches,
		selectedBranchId: selectedBranch?.id || selectedBranchId,
		adjustments,
		pagination,
		metrics,
		filters: { search, tipo, estatus, fechaDesde, fechaHasta },
		error: errorMsg,
		canCreate,
		canUpdate,
		canVoid,
		canDelete,
		canSeeOthers,
		userProfitCode: profile?.profit_user || ''
	};
});

export const actions: Actions = {
	getDetail: protectAction('inv_adjustments', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		const canSeeOthers = hasPermission(profile, 'inv_adjustments', 'others');
		const formData = await request.formData();
		const branchId = String(formData.get('branch_id') || '').trim();
		const ajueNum = String(formData.get('ajue_num') || '').trim();

		if (!ajueNum) return fail(400, { message: 'Número de ajuste requerido.' });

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

			const res = await agentClient.request<any>(
				`/ajustes/${encodeURIComponent(ajueNum)}?sede=${encodeURIComponent(branch.id)}`
			);
			if (!res?.success || !res?.data) {
				return fail(404, { message: res?.message || `No se encontró el ajuste ${ajueNum}.` });
			}

			if (!canSeeOthers && !isOwnedByProfile(res.data?.co_us_in, profile)) {
				return fail(403, { message: 'No tienes permiso para ver ajustes de otros usuarios.' });
			}

			return { success: true, detail: res.data };
		} catch (err: any) {
			return fail(500, { message: err?.message || 'Error consultando detalle del ajuste.' });
		}
	}),

	voidAdjustment: protectAction('inv_adjustments', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		const canVoid = hasPermission(profile, 'inv_adjustments', 'void');
		if (!canVoid) {
			return fail(403, { message: 'No tienes permiso para ANULAR ajustes de inventario.' });
		}
		const canSeeOthers = hasPermission(profile, 'inv_adjustments', 'others');

		const formData = await request.formData();
		const branchId = String(formData.get('branch_id') || '').trim();
		const ajueNum = String(formData.get('ajue_num') || '').trim();

		if (!ajueNum) return fail(400, { message: 'Número de ajuste requerido.' });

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
				const detailRes = await agentClient.request<any>(
					`/ajustes/${encodeURIComponent(ajueNum)}?sede=${encodeURIComponent(branch.id)}`
				);
				if (!detailRes?.success || !detailRes?.data) {
					return fail(404, { message: detailRes?.message || `No se encontró el ajuste ${ajueNum}.` });
				}
				if (!isOwnedByProfile(detailRes.data?.co_us_in, profile)) {
					return fail(403, { message: 'No tienes permiso para anular ajustes de otros usuarios.' });
				}
			}

			const res = await agentClient.request<any>(
				`/ajustes/${encodeURIComponent(ajueNum)}/anular`,
				{
					method: 'POST',
					body: JSON.stringify({
						branch_id: branch.id,
						profit_user: profile?.profit_user || 'PROFIT'
					})
				}
			);

			if (!res?.success) {
				return fail(400, { message: res?.message || `No se pudo anular el ajuste ${ajueNum}.` });
			}

			try {
				await logAction({
					uid: profile?.id ?? null,
					user_email: profile?.email ?? 'system',
					action: 'DELETE',
					module: 'AJUSTES_INVENTARIO',
					record_id: ajueNum,
					branch_id: branch.id,
					old_data: { ajue_num: ajueNum, anulado: false },
					new_data: { ajue_num: ajueNum, anulado: true, action_type: 'VOID' },
					source: 'cloud'
				});
			} catch (auditErr) {
				console.error('[AJUSTES AUDIT VOID ERROR]:', auditErr);
			}

			return {
				success: true,
				message: res?.message || `Ajuste ${ajueNum} anulado exitosamente.`
			};
		} catch (err: any) {
			return fail(500, { message: err?.message || `Error al anular ajuste ${ajueNum}.` });
		}
	}),

	deleteAdjustment: protectAction('inv_adjustments', async ({ request, locals, fetch }) => {
		const profile = (locals as any).profile;
		if (!hasPermission(profile, 'inv_adjustments', 'delete')) {
			return fail(403, { message: 'No tienes permiso para ELIMINAR ajustes de inventario.' });
		}
		const canSeeOthers = hasPermission(profile, 'inv_adjustments', 'others');

		const formData = await request.formData();
		const branchId = String(formData.get('branch_id') || '').trim();
		const ajueNum = String(formData.get('ajue_num') || '').trim();
		const password = String(formData.get('password') || '');

		if (!ajueNum) return fail(400, { message: 'Número de ajuste requerido.' });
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
				const detailRes = await agentClient.request<any>(
					`/ajustes/${encodeURIComponent(ajueNum)}?sede=${encodeURIComponent(branch.id)}`
				);
				if (detailRes?.success && detailRes?.data) {
					existing = detailRes.data;
				}
			} catch (e) {
				console.warn('[AJUSTES DELETE] Error verificando detalle previo:', e);
			}

			if (!canSeeOthers) {
				if (!existing) {
					return fail(404, { message: `No se encontró el ajuste ${ajueNum}.` });
				}
				if (!isOwnedByProfile(existing.co_us_in, profile)) {
					return fail(403, { message: 'No tienes permiso para eliminar ajustes de otros usuarios.' });
				}
			}

			const profitUserParam = encodeURIComponent(String(profile?.profit_user || 'PROFIT').trim());
			const res = (await agentClient.request<any>(
				`/ajustes/${encodeURIComponent(ajueNum)}?sede=${encodeURIComponent(branch.id)}&profit_user=${profitUserParam}`,
				{ method: 'DELETE' }
			)) as any;

			if (!res?.success) {
				return fail(400, { message: res?.message || `No se pudo eliminar el ajuste ${ajueNum}.` });
			}

			try {
				await logAction({
					uid: profile?.id ?? null,
					user_email: email || profile?.email || 'system',
					action: 'DELETE',
					module: 'AJUSTES_INVENTARIO',
					record_id: ajueNum,
					branch_id: branch.id,
					old_data: existing || { ajue_num: ajueNum },
					new_data: { deleted: true },
					source: 'cloud'
				});
			} catch (auditErr) {
				console.error('[AJUSTES AUDIT DELETE ERROR]:', auditErr);
			}

			return {
				success: true,
				message: res?.message || `Ajuste ${ajueNum} eliminado permanentemente.`
			};
		} catch (err: any) {
			return fail(500, { message: err?.message || `Error al eliminar ajuste ${ajueNum}.` });
		}
	}, 'delete')
};
