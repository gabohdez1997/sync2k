import { protectLoad, protectAction } from '$lib/server/permissions';
import { AgentClient, getAgentError } from '$lib/server/agent';
import { hasPermission } from '$lib/server/auth';
import { logAction } from '$lib/server/audit';
import { getActiveBranches } from '$lib/server/branches';
import { assertWarehousesAllowed, filterAllowedWarehouses } from '$lib/server/warehousePermissions';
import { supabaseAdmin } from '$lib/server/supabase';
import { isPersonaNaturalClient, inferTipoPerFromRif, isContribuyenteEspecialClient, canClientRetainIslr, isFleteServiceItem, isCorteOrService09Item } from '$lib/retention-eligibility';
import { redirect, fail, type Actions } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = protectLoad('sales_orders', async ({ url, locals, fetch }) => {
	const profile = (locals as any).profile;
	if (!profile) throw new Error('Perfil no cargado.');

	const docNumInUrl = url.searchParams.get('doc_num');
	const canCreate = hasPermission(profile, 'sales_orders', 'create');
	const canUpdate = hasPermission(profile, 'sales_orders', 'update');
	const canAccess = docNumInUrl ? canUpdate : canCreate;
	if (!canAccess) {
		throw redirect(303, '/dashboard/sales/orders/history');
	}

	try {
		const allowedBranches = profile.allowed_branches || [];
		if (allowedBranches.length === 0) return { articles: [], branches: [], conceptosIslr: [], tabuladores: [], allowedIslrConcepts: [], error: 'No tienes sucursales asignadas.' };

		const urlBranchId = url.searchParams.get('branch_id');
		const selectedBranch = urlBranchId ? allowedBranches.find(b => b.id === urlBranchId) : allowedBranches[0];

		if (!selectedBranch || !selectedBranch.agent_url) return { articles: [], branches: allowedBranches, conceptosIslr: [], tabuladores: [], allowedIslrConcepts: [], error: 'Sucursal no configurada.' };

		const agentClient = new AgentClient({
			slug: selectedBranch.id, agent_url: selectedBranch.agent_url, agent_api_key: selectedBranch.agent_token
		}, profile, fetch);

		let warehouseList: any[] = [];
		let lineas: any[] = [];
		let categorias: any[] = [];
		let zonas: any[] = [];
		let tiposCliente: any[] = [];
		let conceptosIslr: any[] = [];
		let tabuladores: any[] = [];
		const allowedIslrConcepts: string[] =
			(selectedBranch as any).allowed_islr_concepts ||
			(selectedBranch as any).sql_config?.profit_defaults?.allowed_islr_concepts ||
			[];
		let loadError: string | null = null;

		try {
			const [almaRes, lineasRes, catsRes, zonRes, tcRes, islrRes] = await Promise.all([
				agentClient.request<any>('/catalogos/almacenes').catch((e: any) => ({ success: false, message: e?.message })),
				agentClient.request<any>('/catalogos/lineas').catch((e: any) => ({ success: false, message: e?.message })),
				agentClient.request<any>('/catalogos/categorias').catch(() => ({ data: [] })),
				agentClient.getZonas().catch(() => ({ data: [] })),
				agentClient.getTiposCliente().catch(() => ({ data: [] })),
				agentClient.request<any>('/pagos/conceptos-islr').catch(() => null)
			]);
			loadError = getAgentError(almaRes) || getAgentError(lineasRes);
			warehouseList = (almaRes as any).data || (almaRes as any).items || (Array.isArray(almaRes) ? almaRes : []);
			lineas = (lineasRes as any).data || (lineasRes as any).items || (Array.isArray(lineasRes) ? lineasRes : []);
			categorias = (catsRes as any).data || (catsRes as any).items || (Array.isArray(catsRes) ? catsRes : []);
			zonas = (zonRes as any).data || (zonRes as any).items || (Array.isArray(zonRes) ? zonRes : []);
			tiposCliente = (tcRes as any).data || (tcRes as any).items || (Array.isArray(tcRes) ? tcRes : []);
			conceptosIslr = (islrRes as any)?.data || [];
			tabuladores = (islrRes as any)?.tabuladores || [];
		} catch (e: any) {
			console.error('[ORDERS] Catalog fetch error:', e);
			loadError = e?.message || 'No se pudo conectar con el agente de la sucursal.';
		}

		const branchWarehouseList = warehouseList.filter((a: any) => {
			const co_sucu = a.co_sucu || a.co_sucur || a.sede_id || a.co_sede;
			if (!co_sucu) return true;
			if (co_sucu === selectedBranch.id) return true;
			if (Array.isArray(selectedBranch.profit_branch_codes)) {
				return selectedBranch.profit_branch_codes.some((c: any) => (typeof c === 'string' ? c : c.code) === co_sucu);
			}
			return true;
		});

		const allowedWarehousesForBranch = filterAllowedWarehouses(profile, branchWarehouseList);

		const finalWarehouseIds = allowedWarehousesForBranch.map((a: any) => String(a.co_alma || a.id || a.warehouse_id || '').trim()).filter(Boolean);
		const doc_num = url.searchParams.get('doc_num');
		let preloadedOrder = null;
		if (doc_num) {
			try {
				const qRes = await agentClient.request<any>(`/pedidos/${doc_num}`);
				if (qRes.success && qRes.data) {
					const q = Array.isArray(qRes.data) ? qRes.data[0] : qRes.data;
					if (!q?.anulado && String(q?.status ?? '').trim() === '0') preloadedOrder = q;
				}
			} catch (e) { console.error('[ORDERS] Error loading order for edit:', e); }
		}

		return {
			articles: [], pagination: { total: 0, page: 1, limit: 12, totalPages: 0 },
			branches: allowedBranches, selectedBranchId: selectedBranch.id, preloadedOrder,
			conceptosIslr, tabuladores, allowedIslrConcepts,
			error: loadError,
			context: { branchId: selectedBranch.id, warehouseId: '', finalWarehouseIds, lineas, categorias, zonas, tiposCliente, warehouses: allowedWarehousesForBranch }
		};
	} catch (err: any) {
		return { articles: [], pagination: { total: 0, page: 1, limit: 12, totalPages: 1 }, conceptosIslr: [], tabuladores: [], allowedIslrConcepts: [], error: 'Error: ' + err.message, context: { branches: [] } };
	}
});

export const actions: Actions = {
	searchClient: protectAction('sales_orders', async ({ request, locals, fetch }) => {
		const profile = locals.profile;
		if (!profile) return fail(401, { message: 'Sesión expirada' });
		const formData = await request.formData();
		const rawInput = (formData.get('rif') as string)?.trim() || '';
		const isCodeLike = /^[VJEGPCvjegpc]?[\d]+$/.test(rawInput.replace(/[-\s]/g, ''));
		const searchTerm = isCodeLike ? rawInput.toUpperCase().replace(/[-\s]/g, '') : rawInput;
		const branchId = formData.get('branch_id') as string;
		if (!searchTerm) return fail(400, { message: 'El término de búsqueda es requerido' });
		const branch = profile.allowed_branches?.find(b => b.id === branchId);
		if (!branch) return fail(404, { message: 'Sucursal no encontrada' });
		const agentClient = new AgentClient(branch, profile, fetch);
		try {
			if (isCodeLike) {
				const res = await agentClient.request<any>(`/clientes/${searchTerm}`);
				if (res.success && res.data) {
					const clientData = Array.isArray(res.data) ? res.data.find(c => !c.error) : res.data;
					if (clientData) return { success: true, client: clientData, clients: [clientData] };
				}
				const searchRes = await agentClient.request<any>(`/clientes/search?rif=${searchTerm}`);
				const items = Array.isArray(searchRes.data) ? searchRes.data : (searchRes.data?.items || searchRes.items || []);
				const client = items.find((c: any) => c.rif?.toUpperCase().replace(/[-\s]/g, '') === searchTerm || c.co_cli?.toUpperCase().replace(/[-\s]/g, '') === searchTerm);
				if (client) return { success: true, client: client, clients: [client] };
				return { success: true, client: null, clients: [], message: 'Cliente no encontrado.' };
			} else {
				const searchRes = await agentClient.request<any>(`/clientes/search?descripcion=${encodeURIComponent(searchTerm)}`);
				const items = Array.isArray(searchRes.data) ? searchRes.data : (searchRes.data?.items || searchRes.items || []);
				if (items.length === 1) return { success: true, client: items[0], clients: items };
				if (items.length > 1) return { success: true, client: null, clients: items };
				return { success: true, client: null, clients: [], message: 'Cliente no encontrado.' };
			}
		} catch (e: any) {
			if (e.status === 404) return { success: true, client: null, clients: [] };
			return fail(500, { message: 'Error: ' + e.message });
		}
	}),

	saveCustomer: protectAction('sales_orders', async ({ request, locals, fetch }) => {
		const profile = locals.profile;
		const formData = await request.formData();
		const rawEntries = Object.fromEntries(formData);
		const rawRif = String(formData.get('rif') || rawEntries.co_cli || '').trim();
		const normalizedTipoPer = inferTipoPerFromRif(rawRif, String(formData.get('tipo_per') || '1'));
		const isContribuyente = formData.has('contribuyente');
		const rawPorcEsp = Math.max(0, Math.min(100, parseFloat(formData.get('porc_esp') as string) || 0));
		const isNat = isPersonaNaturalClient({ rif: rawRif, co_cli: String(rawEntries.co_cli || ''), tipo_per: normalizedTipoPer });
		const isEspecial = Boolean(isContribuyente && !isNat && rawPorcEsp > 0 && (formData.has('contribu_e') || formData.has('contribuu_e') || rawPorcEsp > 0));
		const payload: Record<string, any> = { ...rawEntries, tipo_per: normalizedTipoPer, contribuyente: isContribuyente, contribu_e: isEspecial, porc_esp: isEspecial ? rawPorcEsp : 0 };

		// Broadcast: obtener TODAS las sucursales activas (con caché en memoria)
		const targetBranches = await getActiveBranches(fetch);
		if (targetBranches.length === 0) return fail(400, { message: 'No se encontraron sucursales activas.' });

		let successCount = 0; let failedBranches: string[] = []; let createdClient = null;
		console.log(`[ORDERS SAVE BROADCAST] Creando cliente en ${targetBranches.length} sedes...`);
		for (const branch of targetBranches) {
			if (!branch.agent_url) { failedBranches.push(`${branch.name || branch.id}: Sin URL de Agente`); continue; }
			try {
				let verifiedCoSucu = '';
				if (Array.isArray(branch.profit_branch_codes) && branch.profit_branch_codes.length > 0) {
					const def = branch.profit_branch_codes.find((c: any) => c.is_default);
					verifiedCoSucu = def ? def.code : branch.profit_branch_codes[0].code;
				}
				const pDef = branch.sql_config?.profit_defaults || {};
				const branchSeller = (branch.default_seller || pDef.default_seller || '01').trim();
				const branchCta = (branch.default_cta_ingr_egr || pDef.default_cta_ingr_egr || '01').trim();
				const branchZone = (payload.co_zon || branch.default_zone || pDef.default_zone || '01').trim();
				const branchType = (payload.tip_cli || branch.default_client_type || pDef.default_client_type || '01').trim();
				const branchSegment = (payload.co_seg || branch.default_segment || pDef.default_segment || '01').trim();
				const branchPayload = {
					...payload,
					co_ven: branchSeller,
					co_cta_ingr_egr: payload.co_cta_ingr_egr || branchCta,
					co_zon: branchZone,
					tip_cli: branchType,
					co_seg: branchSegment
				};
				const agent = new AgentClient({ slug: branch.id, agent_url: branch.agent_url, agent_api_key: branch.agent_token }, profile, fetch);
				const response = await agent.saveCustomer(branchPayload, true, verifiedCoSucu || branch.id);
				if (response.success) { successCount++; if (!createdClient) createdClient = response.data || branchPayload; }
				else failedBranches.push(`${branch.name}: ${response.message}`);
			} catch (err: any) { failedBranches.push(`${branch.name}: ${err.message}`); }
		}
		if (successCount > 0) {
			try {
				await logAction({
					uid:        profile.id ?? null,
					user_email: profile.email ?? 'system',
					action:     'CREATE',
					module:     'CLIENTES',
					record_id:  payload.co_cli as string,
					branch_id:  targetBranches[0].id,
					old_data:   null,
					new_data:   {
						co_cli: payload.co_cli,
						cli_des: payload.cli_des || payload.descripcion,
						broadcast: true,
						success_count: successCount,
						failures: failedBranches,
						source: 'orders_module'
					},
					source: 'cloud'
				});
			} catch (auditErr) {
				console.error('[AUDIT] Error registrando auditoría de cliente:', auditErr);
			}
		}
		return successCount === 0 ? fail(500, { message: 'Error: ' + failedBranches.join(' | ') }) : { success: true, message: 'Cliente creado', client: createdClient };
	}),

	saveOrder: protectAction('sales_orders', async ({ request, locals, fetch }) => {
		const profile = locals.profile;
		const formData = await request.formData();
		const branchId = formData.get('branch_id') as string;
		const orderDataStr = formData.get('order_data') as string;
		if (!orderDataStr) return fail(400, { message: 'Faltan datos' });
		const branch = profile.allowed_branches?.find(b => b.id === branchId);
		if (!branch) return fail(404, { message: 'Sucursal no encontrada' });
		const agentClient = new AgentClient(branch, profile, fetch);
		try {
			const orderData = JSON.parse(orderDataStr);
			const isEdit = !!orderData?.doc_num;
			if (isEdit && !hasPermission(profile, 'sales_orders', 'update')) return fail(403, { message: 'Sin permiso update' });
			if (!isEdit && !hasPermission(profile, 'sales_orders', 'create')) return fail(403, { message: 'Sin permiso create' });

			const warehouseErr = assertWarehousesAllowed(
				profile,
				Array.isArray(orderData?.renglones) ? orderData.renglones.map((r: any) => r?.co_alma || r?.co_alma_selected) : []
			);
			if (warehouseErr) return fail(403, { message: warehouseErr });

			// Validar que no se mezclen servicios de Flete y Corte si el cliente aplica retención de ISLR
			const clientCanRetainIslr =
				canClientRetainIslr(orderData.client) ||
				Boolean(orderData.can_retain_islr) ||
				isContribuyenteEspecialClient(orderData.client) ||
				Boolean(orderData.is_contribuyente_especial);
			if (clientCanRetainIslr && Array.isArray(orderData.renglones)) {
				const hasFlete = orderData.renglones.some((r: any) => isFleteServiceItem(r));
				const hasCorte = orderData.renglones.some((r: any) => isCorteOrService09Item(r));
				if (hasFlete && hasCorte) {
					return fail(400, {
						message: 'El cliente aplica retención de ISLR y no se puede mezclar servicio de Flete con servicio de Corte en un mismo pedido.'
					});
				}
			}
			const enrichedorderData = { ...orderData, co_ven: profile.profit_user, co_cta_ingr_egr: "", isUSD: orderData.showUSD };
			const res: any = await agentClient.request('/pedidos', { method: 'POST', body: JSON.stringify(enrichedorderData) });
			if (res.success || (res.results && res.results[0]?.success)) {
				// Extraer el doc_num desde cualquiera de las posibles respuestas del Agente
				const finalDocNum = res.doc_num || res.data?.doc_num || res.results?.[0]?.doc_num || res.results?.[0]?.data?.doc_num || orderData.doc_num;
				
				// Calcular el total_neto desde los renglones (ya que no se envía desde la web por seguridad)
				let calculatedTotal = 0;
				if (orderData.renglones && Array.isArray(orderData.renglones)) {
					calculatedTotal = orderData.renglones.reduce((sum: number, r: any) => {
						const qty = Number(r.cantidad || 0);
						const price = Number(r.precio || 0);
						const taxRate = Number(r.porc_imp || 0) / 100;
						return sum + (qty * price * (1 + taxRate));
					}, 0);
				}

				try {
					await logAction({
						uid:        profile.id ?? null,
						user_email: profile.email ?? 'system',
						action:     isEdit ? 'UPDATE' : 'CREATE',
						module:     'PEDIDOS',
						record_id:  String(finalDocNum),
						branch_id:  branchId,
						old_data:   isEdit ? { doc_num: orderData.doc_num } : null,
						new_data:   { 
							doc_num: String(finalDocNum),
							co_cli: enrichedorderData.co_cli,
							total: calculatedTotal, 
							items: orderData.renglones?.length,
							isUSD: enrichedorderData.isUSD 
						},
						source: 'cloud'
					});
				} catch (auditErr) {
					console.error('[AUDIT] Error registrando auditoría de pedido:', auditErr);
				}
				return { success: true, message: 'Pedido guardado' };
			}
			return fail(400, { message: res.message || 'Error en Profit' });
		} catch (e: any) { return fail(500, { message: e.message }); }
	}),

	searchQuotes: protectAction('sales_orders', async ({ request, locals, fetch }) => {
		const profile = locals.profile;
		const formData = await request.formData();
		const branchId = formData.get('branch_id') as string;
		const search = formData.get('search') as string;
		
		const branch = profile.allowed_branches?.find(b => b.id === branchId);
		if (!branch) return fail(404, { message: 'Sucursal no encontrada' });

		const canSeeOthers = hasPermission(profile, 'sales_quotes', 'others') || hasPermission(profile, 'sales_orders', 'others');
		let url = `/cotizaciones?limit=50&only_available=true`;
		if (search) url += `&search=${encodeURIComponent(search)}`;
		if (!canSeeOthers) url += `&co_ven=${encodeURIComponent(profile.profit_user)}`;
		
		// IMPORTANTE: Enviar el UUID de la sede para que el agente filtre correctamente los targets
		url += `&sede=${encodeURIComponent(branchId)}`;

		const agentClient = new AgentClient(branch, profile, fetch);
		try {
			const res = await agentClient.request<any>(url);
			return { success: true, quotes: res.data || [] };
		} catch (e: any) {
			return fail(500, { message: e.message });
		}
	}),

	getQuoteDetail: protectAction('sales_orders', async ({ request, locals, fetch }) => {
		const profile = locals.profile;
		const formData = await request.formData();
		const branchId = formData.get('branch_id') as string;
		const doc_num = formData.get('doc_num') as string;

		const branch = profile.allowed_branches?.find(b => b.id === branchId);
		if (!branch) return fail(404, { message: 'Sucursal no encontrada' });

		const agentClient = new AgentClient(branch, profile, fetch);
		try {
			const res = await agentClient.request<any>(`/cotizaciones/${doc_num}?sede=${encodeURIComponent(branchId)}`);
			// El agente devuelve un array en data para el detalle (multi-sede)
			const quote = Array.isArray(res.data) ? res.data[0] : res.data;
			return { success: true, quote: quote || null };
		} catch (e: any) {
			return fail(500, { message: e.message });
		}
	})
};


