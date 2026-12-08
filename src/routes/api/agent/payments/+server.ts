import { json } from '@sveltejs/kit';
import { AgentClient } from '$lib/server/agent';
import { supabaseAdmin } from '$lib/server/supabase';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals, fetch }) => {
	try {
		const profile = locals.profile;
		if (!profile) return json({ error: 'Sesión no válida' }, { status: 401 });

		const branchId = url.searchParams.get('branch_id');
		const allowedBranches = profile.allowed_branches || [];
		const branch = allowedBranches.find(b => b.id === branchId) || allowedBranches[0];

		if (!branch || !branch.agent_url) {
			return json({ error: 'Sucursal no configurada' }, { status: 400 });
		}

		const agentClient = new AgentClient({
			slug: branch.id,
			agent_url: branch.agent_url,
			agent_api_key: branch.agent_token
		}, profile, fetch);

		const page = parseInt(url.searchParams.get('page') || '1');
		const limit = parseInt(url.searchParams.get('limit') || '12');
		const search = url.searchParams.get('search') || '';
		const co_cli = url.searchParams.get('co_cli') || '';
		const co_us_in = url.searchParams.get('co_us_in') || '';
		const fec_d = url.searchParams.get('fec_d') || '';
		const fec_h = url.searchParams.get('fec_h') || '';

		const params = new URLSearchParams();
		params.set('page', String(page));
		params.set('limit', String(limit));
		if (search) params.set('search', search);
		if (co_cli) params.set('co_cli', co_cli);
		if (co_us_in) params.set('co_us_in', co_us_in);
		if (fec_d) params.set('fec_d', fec_d);
		if (fec_h) params.set('fec_h', fec_h);

		const resData: any = await agentClient.request<any>(`/cobros?${params.toString()}`);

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
		console.error('[API PAYMENTS GET] Error:', e.message);
		return json({ error: e.message }, { status: 500 });
	}
};

export const POST: RequestHandler = async ({ request, url, locals, fetch }) => {
	try {
		const profile = locals.profile;
		if (!profile) return json({ error: 'Sesión no válida' }, { status: 401 });

		const branchId = url.searchParams.get('branch_id');
		const allowedBranches = profile.allowed_branches || [];
		const branch = allowedBranches.find(b => b.id === branchId) || allowedBranches[0];

		if (!branch || !branch.agent_url) {
			return json({ error: 'Sucursal no configurada' }, { status: 400 });
		}

		const agentClient = new AgentClient({
			slug: branch.id,
			agent_url: branch.agent_url,
			agent_api_key: branch.agent_token
		}, profile, fetch);

		const body = await request.json();

		const resData: any = await agentClient.request<any>(`/cobros`, {
			method: 'POST',
			body: JSON.stringify(body)
		});

		if (resData && (resData.success || resData.success !== false)) {
			try {
				const firstRes = Array.isArray(resData.results) ? resData.results[0] : null;
				const docNum = resData.data?.doc_num || resData.doc_num || firstRes?.doc_num || '';
				const advDocObj = resData.advance_doc || resData.data?.advance_doc || firstRes?.advance_doc || null;
				const advDocNum = advDocObj?.nro_doc || '';
				const movBan = resData.mov_ban || resData.data?.mov_ban || firstRes?.mov_ban || null;
				const movCaja = resData.mov_caja || resData.data?.mov_caja || firstRes?.mov_caja || null;
				await supabaseAdmin.from('audit_log').insert({
					action: 'CREATE',
					module: body.is_advance ? 'cash_advances' : 'cash_payments',
					record_id: advDocNum || docNum,
					user_email: profile.email ?? 'system',
					branch_id: branchId || branch.id,
					metadata: {
						message: body.is_advance
							? `Anticipo AJNM ${advDocNum} (Cobro ${docNum}) registrado con éxito`
							: `Cobro ${docNum} creado con éxito`,
						doc_num: docNum,
						is_advance: Boolean(body.is_advance),
						advance_doc: advDocObj,
						mov_ban: movBan,
						mov_caja: movCaja,
						client_code: body.co_cli,
						total_monto: body.monto
					}
				});
			} catch (auditError) {
				console.error('Error al guardar log de auditoría de cobro:', auditError);
			}
		}

		return json(resData);
	} catch (e: any) {
		console.error('[API PAYMENTS POST] Error:', e.message);
		return json({ error: e.message }, { status: 500 });
	}
};
