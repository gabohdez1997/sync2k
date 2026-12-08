import { json } from '@sveltejs/kit';
import { AgentClient, getAgentError } from '$lib/server/agent';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals, fetch }) => {
	try {
		const profile = locals.profile;
		if (!profile) return json({ success: false, message: 'Sesión no válida' }, { status: 401 });

		const branchId = url.searchParams.get('branch_id');
		const allowedBranches = profile.allowed_branches || [];
		const branch = allowedBranches.find((b: any) => b.id === branchId) || allowedBranches[0];

		if (!branch || !branch.agent_url) {
			return json({ success: false, message: 'Sucursal no configurada' }, { status: 400 });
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
		const limit = parseInt(url.searchParams.get('limit') || '12');
		const search = url.searchParams.get('search') || '';
		const estado = url.searchParams.get('estado') || 'disponibles';
		const co_us_in = url.searchParams.get('co_us_in') || '';
		const fec_d = url.searchParams.get('fec_d') || '';
		const fec_h = url.searchParams.get('fec_h') || '';

		const params = new URLSearchParams();
		params.set('page', String(page));
		params.set('limit', String(limit));
		params.set('estado', estado);
		if (search) params.set('search', search);
		if (co_us_in) params.set('co_us_in', co_us_in);
		if (fec_d) params.set('fec_d', fec_d);
		if (fec_h) params.set('fec_h', fec_h);

		const resData: any = await agentClient.request<any>(`/cobros/anticipos?${params.toString()}`);
		const agentErr = getAgentError(resData);
		if (agentErr) {
			if (agentErr.toLowerCase().includes('cobro no encontrado')) {
				return json(
					{
						success: false,
						message:
							'El agente de esta sucursal (sync2k-agent) aún no tiene actualizado routes/cobros.js con la ruta /cobros/anticipos. Actualiza y reinicia el agente en el servidor de la sede.'
					},
					{ status: 502 }
				);
			}
			return json({ success: false, message: agentErr }, { status: 502 });
		}

		const pagination = resData.data?.pagination || resData.pagination || {};
		return json({
			success: true,
			data: resData.data?.items || resData.items || resData.data || [],
			pagination: {
				total: pagination.total || 0,
				page: pagination.currentPage || pagination.page || page,
				limit: pagination.limit || limit,
				totalPages: pagination.pages || pagination.totalPages || 0
			}
		});
	} catch (e: any) {
		console.error('[API PAYMENTS ADVANCES GET] Error:', e.message);
		return json({ success: false, message: e.message }, { status: 500 });
	}
};
