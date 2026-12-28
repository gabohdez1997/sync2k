import { protectLoad, protectAction } from '$lib/server/permissions';
import { AgentClient, getAgentError } from '$lib/server/agent';
import { logAction } from '$lib/server/audit';
import { fail } from '@sveltejs/kit';
import { supabaseAdmin } from '$lib/server/supabase';
import {
	assertWarehousesAllowed,
	filterAllowedWarehouses,
	filterArticleAvailability,
	isWarehouseAllowed
} from '$lib/server/warehousePermissions';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = protectLoad('sec_articles', async ({ url, locals, fetch }) => {
	try {
		const userProfile = (locals as any).profile;

		// ─── 1. LOAD ALL BRANCHES FROM SUPABASE ────────────────────────────────
		let allBranches: any[] = [];
		const { data: dbBranches, error } = await supabaseAdmin
			.from('branches')
			.select('id, name, agent_url, agent_token, profit_branch_codes, active, sort_order')
			.eq('active', true)
			.order('sort_order')
			.order('name');

		if (error) {
			console.error('[ARTICLES] Supabase branches error:', error.message);
		} else if (dbBranches) {
			allBranches = dbBranches.map(b => {
				// Evaluar codigo asociado por el Agente (Profit)
				let defaultCode = '';
				let isDefault = false;
				if (Array.isArray(b.profit_branch_codes) && b.profit_branch_codes.length > 0) {
					const def = b.profit_branch_codes.find((c: any) => c.is_default);
					if (def) {
						defaultCode = def.code;
						isDefault = true;
					} else {
						defaultCode = b.profit_branch_codes[0].code;
					}
				}

				return {
					id: b.id,
					name: b.name,
					agent_url: b.agent_url,
					agent_token: b.agent_token,
					co_sucu: defaultCode,
					is_default: isDefault
				};
			});
		}

		// Filter branches by user permissions
		const profileAllowed = userProfile?.allowed_branches || [];
		const profileBranchIds: string[] = Array.isArray(profileAllowed) 
			? profileAllowed.map((b: any) => (typeof b === 'object' ? b.id : b))
			: [];
		
		const profileWarehouses: string[] = userProfile?.allowed_warehouses || [];
			
		const isAdmin = profileBranchIds.length === 0;

		const allowedBranches = isAdmin
			? allBranches
			: allBranches.filter(b => profileBranchIds.includes(b.id));

		// If no branches allowed/configured, fast return
		if (allowedBranches.length === 0) {
			return {
				articles: [],
				branches: allowedBranches,
				context: null,
				requireBranchSelection: true
			};
		}

		// Selected branch from URL or default
		const urlBranchId = url.searchParams.get('branch_id');
		const defaultBranch = allowedBranches.find(b => b.is_default);
		
		const branchId = (urlBranchId && allowedBranches.some(b => b.id === urlBranchId))
			? urlBranchId
			: (defaultBranch?.id || allowedBranches[0]?.id || '');

		let selectedBranchObj = allowedBranches.find(b => b.id === branchId);

		if (!selectedBranchObj?.agent_url) {
			return {
				articles: [],
				branches: allowedBranches,
				context: null,
				requireBranchSelection: true
			};
		}

		// ─── 2. INIT AGENT CLIENT ────────────────────────────────────────────────
		const agentClient = new AgentClient({
			slug: selectedBranchObj.id,
			agent_url: selectedBranchObj.agent_url,
			agent_api_key: selectedBranchObj.agent_token
		}, (locals as any).profile || undefined, fetch);

		const pageIndex = parseInt(url.searchParams.get('page') || '1', 10);
		const limit = 12;
		const showAll = url.searchParams.get('show_all') === 'true';
		const searchTerm = (url.searchParams.get('search') || '').trim();
		const linea = (url.searchParams.get('linea') || '').trim();
		const categoria = (url.searchParams.get('categoria') || '').trim();
		const ubicacionId = (url.searchParams.get('co_ubicacion') || '').trim();
		const co_alma = (url.searchParams.get('co_alma') || '').trim();

		// ─── 3. LOAD CATALOGS IN PARALLEL ───────────────────────────────────────
		let warehouseList: any[] = [];
		let lineas: any[] = [];
		let categorias: any[] = [];
		let ubicaciones: any[] = [];

		try {
			const [almaRes, lineasRes, catsRes, ubicRes] = await Promise.all([
				agentClient.request<any>('/catalogos/almacenes').catch(() => ({ data: [] })),
				agentClient.request<any>('/catalogos/lineas').catch(() => ({ data: [] })),
				agentClient.request<any>('/catalogos/categorias').catch(() => ({ data: [] })),
				agentClient.request<any>(`/ubicaciones${branchId ? `?sede_id=${branchId}` : ''}`).catch(() => ({ data: [] }))
			]);

			warehouseList = (almaRes as any).data || (almaRes as any).items || (Array.isArray(almaRes) ? almaRes : []);
			lineas = (lineasRes as any).data || (lineasRes as any).items || (Array.isArray(lineasRes) ? lineasRes : []);
			categorias = (catsRes as any).data || (catsRes as any).items || (Array.isArray(catsRes) ? catsRes : []);
			ubicaciones = (ubicRes as any).data || (ubicRes as any).items || (Array.isArray(ubicRes) ? ubicRes : []);
		} catch (e) {
			console.error('[ARTICLES] Catalog fetch error:', e);
		}

		// ─── 4. BUILD WAREHOUSE MAPS ───────────────────────────────────
		// Filter warehouses by user permissions
		const allowedWarehousesForBranch = filterAllowedWarehouses(userProfile, warehouseList);

		const finalWarehouseIds = allowedWarehousesForBranch.map((a: any) => String(a.co_alma || a.id || a.warehouse_id || '').trim()).filter(Boolean);

		// ─── 5. BUILD ENDPOINT & FETCH ARTICLES ───────────────────────────────────
		const params = new URLSearchParams();
		params.set('page', pageIndex.toString());
		params.set('limit', limit.toString());
		if (showAll) params.set('in_stock', 'all');
		if (linea) params.set('linea', linea);
		if (categoria) params.set('categoria', categoria);
		if (ubicacionId) params.set('co_ubicacion', ubicacionId);
		const effectiveCoAlma = co_alma && isWarehouseAllowed(userProfile, co_alma) ? co_alma : '';
		if (effectiveCoAlma) params.set('co_alma', effectiveCoAlma);

		if (searchTerm) {
			params.set('search', searchTerm);
		}

		// Bypass /articulos endpoint size issue by forcing /search with a sort filter fallback
		params.set('sort', url.searchParams.get('sort') || 'default');

		const endpoint = `/articulos/search?${params.toString()}`;

		let articles: any[] = [];
		let resData: any = { success: true, pagination: { total: 0, page: 1, limit: 12, totalPages: 0 } };
		let loadError: string | null = null;

		try {
			const response = await agentClient.request<any>(endpoint);
			loadError = getAgentError(response);
			const rawArticles = (response.data?.items || response.items || response.data || (Array.isArray(response) ? response : []));
			articles = filterArticleAvailability(userProfile, rawArticles, { dropIfEmpty: !showAll });
			resData = response;
		} catch (e: any) {
			console.error('[ARTICLES] Fetch articles error:', e);
			loadError = e?.message || 'No se pudo conectar con el agente de la sucursal.';
		}

		// Extraer permisos CRUD del usuario para esta sección
		const crud = userProfile?.permissions?.['sec_articles'] || { read: true, create: false, update: false, delete: false };

		const returnedData = {
			articles,
			error: loadError,
			branches: allowedBranches,
			crud,
			context: {
				branchId,
				selectedWarehouse: effectiveCoAlma,
				finalWarehouseIds,
				lineas,
				categorias,
				ubicaciones,
				ubicacionId,
				branches: allowedBranches,
				warehouses: allowedWarehousesForBranch
			},
			pagination: {
				page: Number((resData as any).pagination?.currentPage || (resData as any).pagination?.page || pageIndex),
				totalPages: Number((resData as any).pagination?.pages || (resData as any).pagination?.totalPages || 1),
				totalItems: Number((resData as any).pagination?.total || articles.length)
			}
		};
		console.log('[DEBUG PAGINATION]', JSON.stringify(returnedData.pagination));
		return returnedData;

	} catch (e: any) {
		console.error('[ARTICLES] Fatal error:', e);
		return { articles: [], error: `Error interno: ${e.message}`, branches: [] };
	}
});

export const actions: Actions = {
	assignLocations: protectAction('sec_articles', async ({ request, locals, fetch }) => {
		const data = await request.formData();
		const co_art = data.get('co_art') as string;
		const co_ubicacion = (data.get('co_ubicacion') as string) || '';
		const co_ubicacion2 = (data.get('co_ubicacion2') as string) || '';
		const co_ubicacion3 = (data.get('co_ubicacion3') as string) || '';
		const co_alma = (data.get('co_alma') as string) || '01';
		const branchId = data.get('branchId') as string;

		if (!co_art || !branchId) {
			return fail(400, { error: 'Faltan datos requeridos (código de artículo o sucursal).' });
		}

		// --- PERMISSION VALIDATION ---
		const userProfile = locals.profile;
		if (!userProfile) {
			return fail(401, { error: 'Sesión inválida o expirada.' });
		}

		const isAdmin = !userProfile.allowed_branches || userProfile.allowed_branches.length === 0;
		
		if (!isAdmin) {
			const allowedBranchIds = (userProfile.allowed_branches as any[]).map(b => typeof b === 'object' ? b.id : b);
			if (!allowedBranchIds.includes(branchId)) {
				return fail(403, { error: 'No tienes permiso para operar en esta sede.' });
			}
		}

		const warehouseErr = assertWarehousesAllowed(userProfile, [co_alma]);
		if (warehouseErr) {
			return fail(403, { error: warehouseErr });
		}

		try {
			// Fetch branch from Supabase to get Agent details explicitly
			const { data: dbBranch, error: branchErr } = await supabaseAdmin
				.from('branches')
				.select('id, name, agent_url, agent_token, profit_branch_codes')
				.eq('id', branchId)
				.single();

			if (branchErr || !dbBranch?.agent_url) {
				return fail(400, { error: 'No se encontró la configuración del Agente para la sucursal seleccionada.' });
			}

			// Parse profit_branch_codes to find the co_sucu code to send to Profit
			let verifiedCoSucu = '';
			if (Array.isArray(dbBranch.profit_branch_codes) && dbBranch.profit_branch_codes.length > 0) {
				const def = dbBranch.profit_branch_codes.find((c: any) => c.is_default);
				verifiedCoSucu = def ? def.code : dbBranch.profit_branch_codes[0].code;
			}

			const agentClient = new AgentClient({
				slug: dbBranch.id,
				agent_url: dbBranch.agent_url as string,
				agent_api_key: dbBranch.agent_token
			}, (locals as any).profile || undefined, fetch);

			const payload: any = { 
				co_alma, 
				// El agente Profit requiere 'sede' y 'co_sucu'
				sede: branchId,
				co_sucu: verifiedCoSucu, 
				co_ubicacion,
				co_ubicacion2,
				co_ubicacion3,
				usuario_id: locals.profile?.profit_user || 'ADMIN'
			};
			
			const endpoint = `/articulos/${co_art}/ubicaciones`;
			
			// --- STEP 1: GET OLD DATA FOR AUDIT ---
			let oldData: any = null;
			try {
				const currentRes = await agentClient.request(endpoint);
				if ((currentRes as any).success !== false) {
					oldData = (currentRes as any).data || currentRes;
				}
			} catch (e) {
				console.warn('[AUDIT] No se pudo obtener el estado anterior:', e);
			}

			console.log(`[ASSIGN LOCATIONS] REQ: PUT ${endpoint}`, JSON.stringify(payload, null, 2));
			
			let res = await agentClient.request(endpoint, {
				method: 'PUT',
				body: JSON.stringify(payload)
			});

			if ((res as any).success === false) {
				// Retry with technical code on sede if normal branchId fails to map correctly inside Agent
				if ((res as any).message?.toLowerCase().includes('no encontrada') && verifiedCoSucu && verifiedCoSucu !== branchId) {
					payload.sede = verifiedCoSucu;
					console.log(`[ASSIGN LOCATIONS] RETRYING with technical code: ${verifiedCoSucu}`);
					res = await agentClient.request(endpoint, {
						method: 'PUT',
						body: JSON.stringify(payload)
					});
				}
			}

			if ((res as any).success === false) {
				const agentMsg = (res as any).message || (res as any).error || 'Error sin mensaje del agente';
				const agentDetail = (res as any).details || (res as any).data || '';
				return fail(400, { 
					error: `Fallo del Agente: ${agentMsg}`,
					detail: `REQ: ${co_art} | SUCU/SEDE: ${verifiedCoSucu} | ERR: ${typeof agentDetail === 'object' ? JSON.stringify(agentDetail) : agentDetail}`
				});
			}

			// Auditoría
			await logAction({
				uid:          locals.profile?.id ?? null,
				user_email:   locals.profile?.email ?? 'system',
				action:       'UPDATE',
				module:       'UBICACIONES',
				record_id:    co_art,
				branch_id:    branchId,
				old_data:     oldData,
				new_data:     { co_alma, co_ubicacion, co_ubicacion2, co_ubicacion3 },
				source:       'cloud'
			});

			return { success: true, co_art };

		} catch (err: any) {
			console.error('[ASSIGN LOCATIONS] Error:', err);
			return fail(500, { error: `Error interno: ${err.message}` });
		}
	}),

	createLocation: protectAction('sec_articles', async ({ request, locals, fetch }) => {
		const fd = await request.formData();
		const branchId = String(fd.get('branchId') || fd.get('branch_id') || '').trim();
		const coUbicacion = String(fd.get('co_ubicacion') || '').trim().toUpperCase().replace(/\s+/g, '');
		const desUbicacion = String(fd.get('des_ubicacion') || '').trim();

		if (!branchId || !coUbicacion || !desUbicacion) {
			return fail(400, { message: 'Sucursal, código (máx. 6 caracteres) y descripción son obligatorios.' });
		}
		if (coUbicacion.length > 6) {
			return fail(400, { message: 'El código de ubicación en Profit Plus no puede superar los 6 caracteres.' });
		}

		const userProfile = locals.profile;
		if (!userProfile) return fail(401, { message: 'Sesión inválida o expirada.' });

		const allowedBranchIds = (userProfile.allowed_branches as any[] || []).map(b => typeof b === 'object' ? b.id : b);
		if (allowedBranchIds.length > 0 && !allowedBranchIds.includes(branchId)) {
			return fail(403, { message: 'No tienes permiso para operar en esta sede.' });
		}

		try {
			const { data: dbBranch, error: branchErr } = await supabaseAdmin
				.from('branches')
				.select('id, name, agent_url, agent_token, profit_branch_codes')
				.eq('id', branchId)
				.single();

			if (branchErr || !dbBranch?.agent_url) {
				return fail(400, { message: 'Sucursal sin configuración de agente.' });
			}

			let verifiedCoSucu = '01';
			if (Array.isArray(dbBranch.profit_branch_codes) && dbBranch.profit_branch_codes.length > 0) {
				const def = dbBranch.profit_branch_codes.find((c: any) => c.is_default);
				verifiedCoSucu = def ? def.code : dbBranch.profit_branch_codes[0].code;
			}

			const agentClient = new AgentClient(
				{ slug: dbBranch.id, agent_url: dbBranch.agent_url as string, agent_api_key: dbBranch.agent_token },
				userProfile,
				fetch
			);

			const res = (await agentClient.request('/ubicaciones', {
				method: 'POST',
				body: JSON.stringify({
					id: coUbicacion,
					descripcion: desUbicacion,
					sede: branchId,
					co_sucu: verifiedCoSucu
				})
			})) as any;

			if (!res?.success) {
				return fail(400, { message: res?.message || res?.error || 'No se pudo crear la ubicación en Profit Plus.' });
			}

			await logAction({
				uid: userProfile.id ?? null,
				user_email: userProfile.email ?? 'system',
				action: 'CREATE',
				module: 'UBICACIONES',
				record_id: coUbicacion,
				branch_id: branchId,
				old_data: null,
				new_data: { co_ubicacion: coUbicacion, des_ubicacion: desUbicacion },
				source: 'cloud'
			});

			return { success: true, message: `Ubicación ${coUbicacion} creada correctamente.` };
		} catch (err: any) {
			return fail(500, { message: err?.message || 'Error creando ubicación.' });
		}
	}, 'create'),

	updateLocation: protectAction('sec_articles', async ({ request, locals, fetch }) => {
		const fd = await request.formData();
		const branchId = String(fd.get('branchId') || fd.get('branch_id') || '').trim();
		const coUbicacion = String(fd.get('co_ubicacion') || '').trim().toUpperCase();
		const desUbicacion = String(fd.get('des_ubicacion') || '').trim();

		if (!branchId || !coUbicacion || !desUbicacion) {
			return fail(400, { message: 'Sucursal, código y descripción son obligatorios.' });
		}

		const userProfile = locals.profile;
		if (!userProfile) return fail(401, { message: 'Sesión inválida o expirada.' });

		const allowedBranchIds = (userProfile.allowed_branches as any[] || []).map(b => typeof b === 'object' ? b.id : b);
		if (allowedBranchIds.length > 0 && !allowedBranchIds.includes(branchId)) {
			return fail(403, { message: 'No tienes permiso para operar en esta sede.' });
		}

		try {
			const { data: dbBranch, error: branchErr } = await supabaseAdmin
				.from('branches')
				.select('id, name, agent_url, agent_token, profit_branch_codes')
				.eq('id', branchId)
				.single();

			if (branchErr || !dbBranch?.agent_url) {
				return fail(400, { message: 'Sucursal sin configuración de agente.' });
			}

			let verifiedCoSucu = '01';
			if (Array.isArray(dbBranch.profit_branch_codes) && dbBranch.profit_branch_codes.length > 0) {
				const def = dbBranch.profit_branch_codes.find((c: any) => c.is_default);
				verifiedCoSucu = def ? def.code : dbBranch.profit_branch_codes[0].code;
			}

			const agentClient = new AgentClient(
				{ slug: dbBranch.id, agent_url: dbBranch.agent_url as string, agent_api_key: dbBranch.agent_token },
				userProfile,
				fetch
			);

			const res = (await agentClient.request(`/ubicaciones/${encodeURIComponent(coUbicacion)}`, {
				method: 'PUT',
				body: JSON.stringify({
					descripcion: desUbicacion,
					sede: branchId,
					co_sucu: verifiedCoSucu
				})
			})) as any;

			if (!res?.success) {
				return fail(400, { message: res?.message || res?.error || 'No se pudo actualizar la ubicación en Profit Plus.' });
			}

			await logAction({
				uid: userProfile.id ?? null,
				user_email: userProfile.email ?? 'system',
				action: 'UPDATE',
				module: 'UBICACIONES',
				record_id: coUbicacion,
				branch_id: branchId,
				old_data: null,
				new_data: { co_ubicacion: coUbicacion, des_ubicacion: desUbicacion },
				source: 'cloud'
			});

			return { success: true, message: `Ubicación ${coUbicacion} actualizada correctamente.` };
		} catch (err: any) {
			return fail(500, { message: err?.message || 'Error actualizando ubicación.' });
		}
	}, 'update'),

	deleteLocation: protectAction('sec_articles', async ({ request, locals, fetch }) => {
		const fd = await request.formData();
		const branchId = String(fd.get('branchId') || fd.get('branch_id') || '').trim();
		const coUbicacion = String(fd.get('co_ubicacion') || '').trim().toUpperCase();

		if (!branchId || !coUbicacion) {
			return fail(400, { message: 'Sucursal y código de ubicación son obligatorios.' });
		}

		const userProfile = locals.profile;
		if (!userProfile) return fail(401, { message: 'Sesión inválida o expirada.' });

		const allowedBranchIds = (userProfile.allowed_branches as any[] || []).map(b => typeof b === 'object' ? b.id : b);
		if (allowedBranchIds.length > 0 && !allowedBranchIds.includes(branchId)) {
			return fail(403, { message: 'No tienes permiso para operar en esta sede.' });
		}

		try {
			const { data: dbBranch, error: branchErr } = await supabaseAdmin
				.from('branches')
				.select('id, name, agent_url, agent_token')
				.eq('id', branchId)
				.single();

			if (branchErr || !dbBranch?.agent_url) {
				return fail(400, { message: 'Sucursal sin configuración de agente.' });
			}

			const agentClient = new AgentClient(
				{ slug: dbBranch.id, agent_url: dbBranch.agent_url as string, agent_api_key: dbBranch.agent_token },
				userProfile,
				fetch
			);

			const res = (await agentClient.request(
				`/ubicaciones/${encodeURIComponent(coUbicacion)}?sede=${encodeURIComponent(branchId)}`,
				{ method: 'DELETE' }
			)) as any;

			if (!res?.success) {
				const message =
					res?.results?.[0]?.error ||
					res?.message ||
					res?.error ||
					'No se pudo eliminar la ubicación en Profit Plus.';
				return fail(400, { message });
			}

			await logAction({
				uid: userProfile.id ?? null,
				user_email: userProfile.email ?? 'system',
				action: 'DELETE',
				module: 'UBICACIONES',
				record_id: coUbicacion,
				branch_id: branchId,
				old_data: { co_ubicacion: coUbicacion },
				new_data: null,
				source: 'cloud'
			});

			return {
				success: true,
				deletedCode: coUbicacion,
				message: `Ubicación ${coUbicacion} eliminada correctamente.`
			};
		} catch (err: any) {
			return fail(500, { message: err?.message || 'Error eliminando ubicación.' });
		}
	}, 'delete')
};
