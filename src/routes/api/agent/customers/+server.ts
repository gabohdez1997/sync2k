// src/routes/api/agent/customers/+server.ts
import { json } from '@sveltejs/kit';
import { AgentClient } from '$lib/server/agent';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals, fetch }) => {
	try {
		const profile = locals.profile;
		if (!profile) return json({ error: 'Sesión no válida' }, { status: 401 });

		const branchId = url.searchParams.get('branch_id');
		const allowedBranches = profile.allowed_branches || [];
		const branch = allowedBranches.find((b: any) => b.id === branchId) || allowedBranches[0];

		if (!branch || !branch.agent_url) {
			return json({ error: 'Sucursal no configurada' }, { status: 400 });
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

		const page = parseInt(url.searchParams.get('page') || '1');
		const limit = parseInt(url.searchParams.get('limit') || '20');
		const search = (url.searchParams.get('search') || '').trim();

		const extractItems = (res: any) =>
			res?.data?.items || res?.items || res?.data || (Array.isArray(res) ? res : []);

		let items: any[] = [];
		let pagination: any = {};

		if (!search) {
			const params = new URLSearchParams({
				page: String(page),
				limit: String(limit)
			});
			const resData: any = await agentClient.request<any>(`/clientes?${params.toString()}`);
			items = extractItems(resData);
			pagination = resData?.data?.pagination || resData?.pagination || {};
		} else {
			// 1. Intentar búsqueda unificada OR (?q=...) en agentes actualizados
			const unifiedParams = new URLSearchParams({
				page: String(page),
				limit: String(limit),
				q: search
			});
			const unifiedRes: any = await agentClient.request<any>(
				`/clientes/search?${unifiedParams.toString()}`
			);

			if (unifiedRes && unifiedRes.success !== false) {
				items = extractItems(unifiedRes);
				pagination = unifiedRes?.data?.pagination || unifiedRes?.pagination || {};
			} else {
				// 2. Fallback compatible con agentes sin parámetro ?q= (búsquedas separadas por descripción, código y RIF)
				const makeQuery = (field: 'descripcion' | 'co_cli' | 'rif') => {
					const p = new URLSearchParams({
						page: String(page),
						limit: String(limit)
					});
					p.set(field, search);
					return agentClient
						.request<any>(`/clientes/search?${p.toString()}`)
						.catch(() => ({ success: false, data: [] }));
				};

				const [byDesc, byCode, byRif] = await Promise.all([
					makeQuery('descripcion'),
					makeQuery('co_cli'),
					makeQuery('rif')
				]);

				const mergedMap = new Map<string, any>();
				for (const group of [extractItems(byCode), extractItems(byRif), extractItems(byDesc)]) {
					for (const item of group) {
						const key = String(item?.co_cli || '').trim().toUpperCase();
						if (key && !mergedMap.has(key)) {
							mergedMap.set(key, item);
						}
					}
				}
				items = Array.from(mergedMap.values()).slice(0, limit);
				pagination = {
					total: mergedMap.size,
					page,
					limit,
					totalPages: Math.ceil(mergedMap.size / limit)
				};
			}
		}

		return json({
			success: true,
			data: items,
			pagination: {
				total: pagination.total || items.length || 0,
				page: pagination.currentPage || pagination.page || page,
				limit: pagination.limit || limit,
				totalPages: pagination.pages || pagination.totalPages || 0
			}
		});
	} catch (e: any) {
		console.error('[API CUSTOMERS] Error:', e.message);
		return json({ error: e.message }, { status: 500 });
	}
};
