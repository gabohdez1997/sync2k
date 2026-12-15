import { protectLoad, protectAction } from '$lib/server/permissions';
import { AgentClient, getAgentError } from '$lib/server/agent';
import { logAction } from '$lib/server/audit';
import { fail } from '@sveltejs/kit';
import { supabaseAdmin } from '$lib/server/supabase';
import { filterAllowedWarehouses, filterArticleAvailability } from '$lib/server/warehousePermissions';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = protectLoad('sec_article_images', async ({ url, locals, fetch }) => {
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
		// Listar todos los articulos activos sin restringir por existencia
		params.set('in_stock', 'all');
		if (linea) params.set('linea', linea);
		if (categoria) params.set('categoria', categoria);
		if (ubicacionId) params.set('co_ubicacion', ubicacionId);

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
			articles = filterArticleAvailability(userProfile, rawArticles);
			resData = response;
		} catch (e: any) {
			console.error('[ARTICLES] Fetch articles error:', e);
			loadError = e?.message || 'No se pudo conectar con el agente de la sucursal.';
		}

		// Extraer permisos CRUD del usuario para esta sección
		const crud = userProfile?.permissions?.['sec_article_images'] || { read: true, create: false, update: false, delete: false };

		const returnedData = {
			articles,
			error: loadError,
			branches: allowedBranches,
			crud,
			context: {
				branchId,
				finalWarehouseIds,
				lineas,
				categorias,
				ubicaciones,
				ubicacionId,
				branches: allowedBranches,
				warehouses: allowedWarehousesForBranch
			},
			pagination: {
				page: Number((resData as any).pagination?.currentPage || (resData as any).pagination?.page || (resData as any).page || pageIndex),
				totalPages: Number((resData as any).pagination?.pages || (resData as any).pagination?.totalPages || (resData as any).total_pages || (resData as any).totalPages || 1),
				totalItems: Number((resData as any).pagination?.total || (resData as any).total_items || (resData as any).totalItems || articles.length)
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
	updateImage: protectAction('sec_article_images', async ({ request, locals, fetch }) => {
		const data = await request.formData();
		const co_art = data.get('co_art') as string;
		const imageFile = data.get('imageFile') as File | null;
		const branchId = data.get('branchId') as string;
		const oldImageFile = data.get('oldImageFile') as string | null;

		if (!co_art || !branchId || !imageFile) {
			return fail(400, { error: 'Faltan datos requeridos (código de artículo, imagen o sucursal).' });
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

		try {
			// Fetch ALL branches from Supabase to update the image in ALL of them
			const { data: dbBranches, error: branchErr } = await supabaseAdmin
				.from('branches')
				.select('id, name, agent_url, agent_token, profit_branch_codes, active')
				.eq('active', true);

			if (branchErr || !dbBranches || dbBranches.length === 0) {
				return fail(400, { error: 'No se encontraron sucursales activas configuradas.' });
			}

			// --- UPLOAD TO SUPABASE ---
			const fileName = `${co_art.trim()}.webp`;
			const arrayBuffer = await imageFile.arrayBuffer();
			const buffer = Buffer.from(arrayBuffer);

			const { error: uploadError } = await supabaseAdmin.storage
				.from('articulos')
				.upload(fileName, buffer, {
					contentType: 'image/webp',
					cacheControl: '300',
					upsert: true
				});

			if (uploadError) {
				return fail(500, { error: `Error subiendo imagen: ${uploadError.message}` });
			}

			const { data: publicUrlData } = supabaseAdmin.storage.from('articulos').getPublicUrl(fileName);
			const imageUrl = publicUrlData.publicUrl;

			let hasAnySuccess = false;
			let errors = [];

			// Sincronizar con todos los agentes
			for (const dbBranch of dbBranches) {
				if (!dbBranch.agent_url) continue;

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
					sede: dbBranch.id,
					co_sucu: verifiedCoSucu, 
					imageUrl: fileName, // Enviamos SOLO el nombre del archivo para no exceder los 60 caracteres
					usuario_id: locals.profile?.profit_user || 'ADMIN'
				};
				
				const endpoint = `/articulos/${co_art}/imagen`;
				
				try {
					let res = await agentClient.request(endpoint, {
						method: 'PUT',
						body: JSON.stringify(payload)
					});

					if ((res as any).success === false && verifiedCoSucu && verifiedCoSucu !== dbBranch.id) {
						if ((res as any).message?.toLowerCase().includes('no encontrada')) {
							payload.sede = verifiedCoSucu;
							res = await agentClient.request(endpoint, {
								method: 'PUT',
								body: JSON.stringify(payload)
							});
						}
					}

					if ((res as any).success === false) {
						const agentMsg = (res as any).message || (res as any).error || 'Error desconocido';
						errors.push(`[${dbBranch.name}] ${agentMsg}`);
					} else {
						hasAnySuccess = true;
					}
				} catch (e: any) {
					errors.push(`[${dbBranch.name}] Error de conexión.`);
				}
			}

			if (!hasAnySuccess) {
				return fail(400, { 
					error: `Fallo del Agente en todas las sedes`,
					detail: errors.join(' | ')
				});
			}

			// Auditoría
			await logAction({
				uid:          locals.profile?.id ?? null,
				user_email:   locals.profile?.email ?? 'system',
				action:       'UPDATE',
				module:       'ARTICLE_IMAGES',
				record_id:    co_art,
				branch_id:    branchId,
				old_data:     oldImageFile ? { imageUrl: oldImageFile } : null,
				new_data:     { imageUrl: fileName },
				source:       'cloud'
			});

			return { 
				success: true, 
				co_art, 
				imageUrl: fileName,
				warning: errors.length > 0 ? `Imagen guardada pero falló en: ${errors.join(', ')}` : null 
			};

		} catch (err: any) {
			console.error('[ASSIGN LOCATIONS] Error:', err);
			return fail(500, { error: `Error interno: ${err.message}` });
		}
	}),

	syncBranchImages: protectAction('sec_article_images', async ({ locals, fetch }) => {
		try {
			// 1. Fetch active branches
			const { data: dbBranches, error: branchErr } = await supabaseAdmin
				.from('branches')
				.select('id, name, agent_url, agent_token, profit_branch_codes, active')
				.eq('active', true);

			if (branchErr || !dbBranches || dbBranches.length === 0) {
				return fail(400, { error: 'No se encontraron sucursales activas configuradas.' });
			}

			// 2. Fetch all files from Storage 'articulos' in paginated batches of 1000
			const storageSet = new Set<string>();
			const PAGE_SIZE = 1000;
			const MAX_PAGES = 50;
			for (let pageIdx = 0; pageIdx < MAX_PAGES; pageIdx++) {
				const offset = pageIdx * PAGE_SIZE;
				const { data: batch, error: listErr } = await supabaseAdmin.storage
					.from('articulos')
					.list('', { limit: PAGE_SIZE, offset, sortBy: { column: 'name', order: 'asc' } });

				if (listErr) {
					console.warn(`[SYNC_IMAGES] Error listando storage (offset=${offset}):`, listErr.message);
					break;
				}
				if (!Array.isArray(batch) || batch.length === 0) break;

				for (const f of batch) {
					if (f?.name) storageSet.add(f.name);
				}

				if (batch.length < PAGE_SIZE) break;
			}

			// Helper to extract timestamp from filename
			const extractImageTimestamp = (filename?: string | null): number => {
				if (!filename || typeof filename !== 'string') return 0;
				const match = filename.trim().match(/-(\d+)\.webp$/i);
				return match ? Number(match[1]) : (filename.trim().length > 0 ? 1 : 0);
			};

			// 3. Query all branches for articles with campo7
			const branchArticleMaps: Array<{ branch: any; map: Map<string, string>; client: AgentClient }> = [];

			for (const dbBranch of dbBranches) {
				if (!dbBranch.agent_url) continue;

				const agentClient = new AgentClient({
					slug: dbBranch.id,
					agent_url: dbBranch.agent_url as string,
					agent_api_key: dbBranch.agent_token
				}, (locals as any).profile || undefined, fetch);

				try {
					const res = await agentClient.request<any>('/query', {
						method: 'POST',
						body: JSON.stringify({
							query: "SELECT RTRIM(co_art) AS co_art, RTRIM(ISNULL(campo7, '')) AS campo7 FROM saArticulo WHERE anulado = 0"
						})
					});

					const items = (res as any).data || (Array.isArray(res) ? res : []);
					const map = new Map<string, string>();
					for (const it of items) {
						if (it.co_art) {
							map.set((it.co_art as string).trim(), (it.campo7 || '').trim());
						}
					}
					branchArticleMaps.push({ branch: dbBranch, map, client: agentClient });
				} catch (e: any) {
					console.warn(`[SYNC_IMAGES] Error consultando sede ${dbBranch.name}:`, e.message);
				}
			}

			if (branchArticleMaps.length === 0) {
				return fail(500, { error: 'No se pudo conectar con los agentes de las sucursales.' });
			}

			// 4. Build master map of valid images per article directly from storage
			const masterMap = new Map<string, string>();
			for (const file of storageSet) {
				const match = file.match(/^([a-zA-Z0-9_-]+)\.webp$/i);
				if (match) {
					masterMap.set(match[1].trim(), file);
				}
			}

			// Complement with any other branch articles if valid in storage
			for (const { map } of branchArticleMaps) {
				for (const [co_art, campo7] of map.entries()) {
					if (!campo7) continue;
					if (!masterMap.has(co_art) && storageSet.has(campo7)) {
						masterMap.set(co_art, campo7);
					}
				}
			}

			// 5. Update branches that are missing or have outdated campo7
			let totalUpdated = 0;
			const branchUpdateCounts: Record<string, number> = {};

			for (const { branch, map, client } of branchArticleMaps) {
				branchUpdateCounts[branch.name] = 0;
				let verifiedCoSucu = '';
				if (Array.isArray(branch.profit_branch_codes) && branch.profit_branch_codes.length > 0) {
					const def = branch.profit_branch_codes.find((c: any) => c.is_default);
					verifiedCoSucu = def ? def.code : branch.profit_branch_codes[0].code;
				}

				for (const [co_art, bestCampo7] of masterMap.entries()) {
					const currentVal = map.get(co_art) || '';
					if (currentVal !== bestCampo7) {
						try {
							const payload = {
								sede: branch.id,
								co_sucu: verifiedCoSucu,
								imageUrl: bestCampo7,
								usuario_id: locals.profile?.profit_user || 'ADMIN'
							};
							const res = await client.request(`/articulos/${co_art}/imagen`, {
								method: 'PUT',
								body: JSON.stringify(payload)
							});

							if ((res as any).success !== false) {
								branchUpdateCounts[branch.name]++;
								totalUpdated++;
							}
						} catch (err: any) {
							console.error(`[SYNC_IMAGES] Error actualizando ${co_art} en ${branch.name}:`, err.message);
						}
					}
				}
			}

			const summaryParts = Object.entries(branchUpdateCounts).map(([name, count]) => `${name}: ${count}`);
			return {
				success: true,
				count: totalUpdated,
				message: totalUpdated > 0 
					? `Sincronización completada (${totalUpdated} cambios: ${summaryParts.join(', ')})`
					: 'Todas las sucursales ya están sincronizadas al 100%.'
			};
		} catch (err: any) {
			console.error('[SYNC_IMAGES_ACTION] Error:', err);
			return fail(500, { error: `Error durante la sincronización: ${err.message}` });
		}
	})
};
