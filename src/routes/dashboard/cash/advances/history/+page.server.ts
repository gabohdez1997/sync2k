import { protectLoad, protectAction } from '$lib/server/permissions';
import { hasPermission } from '$lib/server/auth';
import { supabaseAdmin } from '$lib/server/supabase';
import { AgentClient } from '$lib/server/agent';
import { fail } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = protectLoad('cash_advances', async ({ url, locals, fetch }) => {
	const profile = (locals as any).profile;
	if (!profile) throw new Error('Perfil no cargado.');

	const allowedBranches = profile.allowed_branches || [];
	if (allowedBranches.length === 0) {
		return {
			title: 'Historial de Anticipos',
			branches: [],
			advances: [],
			selectedBranchId: '',
			pagination: { total: 0, page: 1, limit: 12, totalPages: 0 },
			canVoid: false,
			canEdit: false,
			canDelete: false,
			canSeeOthers: false,
			canCreate: false,
			filters: {
				search: '',
				estado: 'disponibles',
				fec_d: '',
				fec_h: ''
			},
			error: 'No tienes sucursales asignadas.'
		};
	}

	const urlBranchId = url.searchParams.get('branch_id');
	const selectedBranch = urlBranchId
		? allowedBranches.find((b: any) => b.id === urlBranchId) || allowedBranches[0]
		: allowedBranches[0];
	const selectedBranchId = selectedBranch ? selectedBranch.id : '';

	let advances: any[] = [];
	let pagination = { total: 0, page: 1, limit: 12, totalPages: 0 };
	let errorMsg = '';

	const canVoid = hasPermission(profile, 'cash_advances', 'void');
	const canEdit = hasPermission(profile, 'cash_advances', 'update');
	const canDelete = hasPermission(profile, 'cash_advances', 'delete');
	const canSeeOthers = hasPermission(profile, 'cash_advances', 'others');
	const canCreate = hasPermission(profile, 'cash_advances', 'create');

	let co_us_in = url.searchParams.get('co_us_in') || '';

	if (!canSeeOthers) {
		const profitUser = (profile.profit_user || '').trim().toUpperCase();
		if (!profitUser) {
			return {
				title: 'Historial de Anticipos',
				branches: allowedBranches,
				advances: [],
				selectedBranchId,
				pagination: { total: 0, page: 1, limit: 12, totalPages: 0 },
				canVoid,
				canEdit,
				canDelete,
				canSeeOthers,
				canCreate,
				filters: {
					search: '',
					estado: 'disponibles',
					fec_d: '',
					fec_h: ''
				},
				error: 'Tu perfil no tiene asociado un usuario de Profit Plus. No puedes visualizar anticipos.'
			};
		}
		co_us_in = profitUser;
	}

	const page = url.searchParams.get('page') || '1';
	const limit = url.searchParams.get('limit') || '12';
	const search = url.searchParams.get('search') || '';
	const estado = url.searchParams.get('estado') || 'disponibles';
	const fec_d = url.searchParams.get('fec_d') || '';
	const fec_h = url.searchParams.get('fec_h') || '';

	if (selectedBranchId) {
		try {
			const qParams = new URLSearchParams();
			qParams.set('branch_id', selectedBranchId);
			qParams.set('page', page);
			qParams.set('limit', limit);
			qParams.set('estado', estado);
			if (search) qParams.set('search', search);
			if (co_us_in) qParams.set('co_us_in', co_us_in);
			if (fec_d) qParams.set('fec_d', fec_d);
			if (fec_h) qParams.set('fec_h', fec_h);

			const res = await fetch(`/api/agent/payments/advances?${qParams.toString()}`);
			const resData = await res.json().catch(() => ({}));
			if (res.ok && resData.success) {
				advances = resData.data || [];
				pagination = resData.pagination || pagination;

				let cashiersMap: Record<string, string> = {};
				const { data: profilesData } = await supabaseAdmin
					.from('profiles')
					.select('profit_user, full_name');
				if (profilesData) {
					profilesData.forEach((p: any) => {
						if (p.profit_user) {
							cashiersMap[p.profit_user.trim().toLowerCase()] = p.full_name;
						}
					});
				}
				advances = advances.map((a: any) => ({
					...a,
					cashier_name: a.co_us_in
						? cashiersMap[a.co_us_in.trim().toLowerCase()] || a.co_us_in
						: '---'
				}));
			} else {
				errorMsg = resData.message || resData.error || `Error del servidor (${res.status})`;
			}
		} catch (e: any) {
			errorMsg = e?.message || 'Error al cargar historial de anticipos.';
		}
	}

	return {
		title: 'Historial de Anticipos',
		branches: allowedBranches,
		advances,
		selectedBranchId,
		pagination,
		canVoid,
		canEdit,
		canDelete,
		canSeeOthers,
		canCreate,
		filters: {
			search,
			estado,
			fec_d,
			fec_h
		},
		error: errorMsg || null
	};
});

export const actions = {
	voidAdvance: protectAction('cash_advances', async ({ request, locals, fetch }) => {
		const formData = await request.formData();
		const cob_num = String(formData.get('cob_num') || '').trim();
		const nro_ajnm = String(formData.get('nro_ajnm') || '').trim();
		const branch_id = String(formData.get('branch_id') || '').trim();
		const password = String(formData.get('password') || '');
		const profile = (locals as any).profile;

		if (!hasPermission(profile, 'cash_advances', 'void')) {
			return fail(403, { success: false, message: 'No tienes permiso para anular anticipos.' });
		}

		if (!cob_num) return fail(400, { success: false, message: 'Número de cobro origen no válido.' });
		if (!branch_id) return fail(400, { success: false, message: 'Sucursal no válida.' });
		if (!password) {
			return fail(400, { success: false, message: 'La contraseña es requerida para confirmar la anulación.' });
		}

		const email = locals.session?.user?.email;
		if (!email) return fail(401, { success: false, message: 'Sesión no válida.' });

		const { error: authErr } = await locals.supabase.auth.signInWithPassword({ email, password });
		if (authErr) return fail(401, { success: false, message: 'Contraseña de confirmación incorrecta.' });

		const branch = profile.allowed_branches?.find((b: any) => b.id === branch_id);
		if (!branch) return fail(403, { success: false, message: 'Sucursal no autorizada.' });

		const agentClient = new AgentClient(branch, profile, fetch);

		try {
			const res: any = await agentClient.request(
				`/cobros/${encodeURIComponent(cob_num)}/anular?sede=${encodeURIComponent(branch.id)}`,
				{ method: 'POST' }
			);
			if (res && res.success) {
				try {
					await supabaseAdmin.from('audit_log').insert({
						action: 'VOID',
						module: 'cash_advances',
						record_id: nro_ajnm || cob_num,
						user_email: email,
						branch_id: branch.id,
						metadata: {
							message: `Anticipo AJNM ${nro_ajnm || cob_num} (Cobro ${cob_num}) anulado exitosamente`,
							cob_num,
							nro_ajnm
						}
					});
				} catch (auditError) {
					console.error('Error al guardar log de auditoría de anulación de anticipo:', auditError);
				}
				return {
					success: true,
					message: `Anticipo ${nro_ajnm || cob_num} (Cobro ${cob_num}) anulado exitosamente.`
				};
			} else {
				return fail(500, { success: false, message: res?.message || 'No se pudo anular el anticipo en el Agente.' });
			}
		} catch (err: any) {
			return fail(500, { success: false, message: `Error de red con el Agente: ${err.message}` });
		}
	}),

	deleteAdvance: protectAction('cash_advances', async ({ request, locals, fetch }) => {
		const formData = await request.formData();
		const cob_num = String(formData.get('cob_num') || '').trim();
		const nro_ajnm = String(formData.get('nro_ajnm') || '').trim();
		const branch_id = String(formData.get('branch_id') || '').trim();
		const password = String(formData.get('password') || '');
		const profile = (locals as any).profile;

		if (!hasPermission(profile, 'cash_advances', 'delete')) {
			return fail(403, { success: false, message: 'No tienes permiso para eliminar anticipos.' });
		}

		if (!cob_num) return fail(400, { success: false, message: 'Número de cobro origen no válido.' });
		if (!branch_id) return fail(400, { success: false, message: 'Sucursal no válida.' });
		if (!password) {
			return fail(400, { success: false, message: 'La contraseña es requerida para confirmar la eliminación.' });
		}

		const email = locals.session?.user?.email;
		if (!email) return fail(401, { success: false, message: 'Sesión no válida.' });

		const { error: authErr } = await locals.supabase.auth.signInWithPassword({ email, password });
		if (authErr) return fail(401, { success: false, message: 'Contraseña de confirmación incorrecta.' });

		const branch = profile.allowed_branches?.find((b: any) => b.id === branch_id);
		if (!branch) return fail(403, { success: false, message: 'Sucursal no autorizada.' });

		const agentClient = new AgentClient(branch, profile, fetch);

		const canSeeOthers = hasPermission(profile, 'cash_advances', 'others');
		if (!canSeeOthers) {
			try {
				const getRes = await agentClient.request<any>(`/cobros/${encodeURIComponent(cob_num)}`);
				const cob = Array.isArray(getRes?.data) ? getRes.data[0] : getRes?.data;
				const userCode = (profile.profit_user || '').trim().toUpperCase();
				const cobUser = (cob?.co_us_in || '').trim().toUpperCase();
				if (cobUser && userCode && cobUser !== userCode) {
					return fail(403, { success: false, message: 'No tienes permiso para eliminar anticipos registrados por otros usuarios.' });
				}
			} catch (e) {
				console.warn('[DELETE ADVANCE] No se pudo verificar pertenencia previa:', e);
			}
		}

		try {
			const res: any = await agentClient.request(
				`/cobros/${encodeURIComponent(cob_num)}?sede=${encodeURIComponent(branch.id)}`,
				{ method: 'DELETE' }
			);

			if (!res?.success) {
				return fail(500, { success: false, message: res?.message || 'No se pudo eliminar el anticipo en Profit Plus.' });
			}

			try {
				await supabaseAdmin.from('audit_log').insert({
					action: 'DELETE',
					module: 'cash_advances',
					record_id: nro_ajnm || cob_num,
					user_email: email,
					branch_id: branch.id,
					metadata: {
						message: `Anticipo AJNM ${nro_ajnm || cob_num} (Cobro ${cob_num}) eliminado permanentemente`,
						cob_num,
						nro_ajnm
					}
				});
			} catch (auditError) {
				console.error('Error al guardar log de auditoría de eliminación de anticipo:', auditError);
			}

			return {
				success: true,
				message: res?.message || `Anticipo ${nro_ajnm || cob_num} eliminado exitosamente.`
			};
		} catch (err: any) {
			return fail(500, { success: false, message: `Error de red al eliminar anticipo: ${err.message}` });
		}
	}, 'delete')
};
