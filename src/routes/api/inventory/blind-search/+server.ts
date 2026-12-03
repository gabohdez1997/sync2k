import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { AgentClient } from '$lib/server/agent';
import { hasPermission } from '$lib/server/auth';
import { getBranchById } from '$lib/server/branches';

export const GET: RequestHandler = async ({ url, locals, fetch }) => {
	const profile = (locals as any).profile;
	if (!profile) {
		return json({ success: false, message: 'Sesión no válida.' }, { status: 401 });
	}

	const canCount = hasPermission(profile, 'inv_physical_count', 'read');
	const canAdmin = hasPermission(profile, 'inv_physical_admin', 'read');
	if (!canCount && !canAdmin) {
		return json({ success: false, message: 'No tienes permiso para buscar artículos de toma física.' }, { status: 403 });
	}

	const branchId = (url.searchParams.get('branch_id') || '').trim();
	const coAlma = (url.searchParams.get('co_alma') || '').trim();
	const search = (url.searchParams.get('search') || '').trim();
	const limit = Math.min(40, Math.max(1, parseInt(url.searchParams.get('limit') || '24', 10) || 24));

	if (!search) {
		return json({ success: true, count: 0, data: [] });
	}

	const allowedBranches = (profile?.allowed_branches || []).filter((b: any) => b?.agent_url);
	const branch = await getBranchById(branchId || allowedBranches[0]?.id || null, allowedBranches, fetch);

	if (!branch || !branch.agent_url) {
		return json({ success: false, message: 'Sucursal no configurada o sin agente.' }, { status: 400 });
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

		const qs = new URLSearchParams({
			sede: branch.id,
			search,
			limit: String(limit)
		});
		if (coAlma) qs.set('co_alma', coAlma);

		const res = (await agentClient.request<any>(`/inventario-fisico/articulo-ciego?${qs.toString()}`)) as any;
		if (!res?.success) {
			return json({ success: false, message: res?.message || 'Error consultando artículos en el agente.' }, { status: 400 });
		}

		// Sanitización defensiva: garantizar que jamás se exponga ningún dato de existencia
		const rawList = Array.isArray(res.data) ? res.data : [];
		const sanitized = rawList.map((item: any) => ({
			co_art: String(item?.co_art || '').trim(),
			art_des: String(item?.art_des || item?.descripcion || item?.co_art || '').trim(),
			modelo: String(item?.modelo || '').trim(),
			ref: String(item?.ref || item?.referencia || '').trim(),
			co_uni: String(item?.co_uni || 'UND').trim(),
			des_uni: String(item?.des_uni || item?.unidad || item?.co_uni || 'UND').trim(),
			co_lin: String(item?.co_lin || '').trim(),
			lin_des: String(item?.lin_des || '').trim(),
			co_cat: String(item?.co_cat || '').trim(),
			cat_des: String(item?.cat_des || '').trim(),
			campo7: String(item?.campo7 || '').trim(),
			co_ubicacion: String(item?.co_ubicacion || '').trim(),
			co_ubicacion2: String(item?.co_ubicacion2 || '').trim(),
			co_ubicacion3: String(item?.co_ubicacion3 || '').trim()
		}));

		return json({ success: true, count: sanitized.length, data: sanitized });
	} catch (err: any) {
		console.error('[INVENTORY BLIND SEARCH ERROR]:', err);
		return json({ success: false, message: err?.message || 'Error conectando con el agente.' }, { status: 500 });
	}
};

