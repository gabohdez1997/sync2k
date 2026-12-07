import { protectLoad } from '$lib/server/permissions';
import { AgentClient, getAgentError } from '$lib/server/agent';
import { hasPermission } from '$lib/server/auth';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = protectLoad('pur_payments', async ({ url, locals, fetch }) => {
	const profile = (locals as any).profile;
	if (!profile) throw new Error('Perfil no cargado.');

	const canCreate = hasPermission(profile, 'pur_payments', 'create');
	if (!canCreate) {
		throw redirect(303, '/dashboard/purchases/payments/history');
	}

	const allowedBranches = profile.allowed_branches || [];
	if (allowedBranches.length === 0) {
		return {
			branches: [],
			selectedBranchId: '',
			cajas: [],
			cuentasBancarias: [],
			bancos: [],
			tarjetasCredito: [],
			conceptosIslr: [],
			cuentasIngrEgr: [],
			defaultCtaEgreso: '',
			activeRate: 1,
			error: 'No tienes sucursales asignadas.'
		};
	}

	const urlBranchId = url.searchParams.get('branch_id');
	const selectedBranch = urlBranchId ? allowedBranches.find((b: any) => b.id === urlBranchId) : allowedBranches[0];
	const selectedBranchId = selectedBranch ? selectedBranch.id : '';

	let cajas: any[] = [];
	let cuentasBancarias: any[] = [];
	let bancos: any[] = [];
	let tarjetasCredito: any[] = [];
	let conceptosIslr: any[] = [];
	let cuentasIngrEgr: any[] = [];
	let defaultCtaEgreso = '';
	let activeRate = 1;
	let errorMsg = '';

	let unidadTributaria = 43;
	let tabuladores: any[] = [];

	if (selectedBranchId) {
		try {
			let firstCatalogError: string | null = null;
			const recordErr = (msg: string | null | undefined) => {
				if (!firstCatalogError && msg) firstCatalogError = msg;
			};

			const fetchCatalog = async (name: string) => {
				try {
					const res = await fetch(`/api/agent/catalogos/${name}?branch_id=${selectedBranchId}`);
					const jsonRes = await res.json().catch(() => ({}));
					if (!res.ok) {
						recordErr(jsonRes.message || jsonRes.error || `Error del servidor (${res.status})`);
						return [];
					}
					if (jsonRes.success === false) {
						recordErr(jsonRes.message || jsonRes.error || 'Error al conectar con el agente.');
						return [];
					}
					return jsonRes.data || [];
				} catch (e: any) {
					recordErr(e?.message || 'Error de conexión con el agente.');
					return [];
				}
			};

			const agentClient = selectedBranch?.agent_url
				? new AgentClient({
					slug: selectedBranch.id,
					agent_url: selectedBranch.agent_url,
					agent_api_key: selectedBranch.agent_token
				}, profile, fetch)
				: null;

			const [cRes, cbRes, bRes, tRes, islrRes, tasaRes, ctasIeRes] = await Promise.all([
				fetchCatalog('cajas'),
				fetchCatalog('cuentas_bancarias'),
				fetchCatalog('bancos'),
				fetchCatalog('tarjetas_credito'),
				fetch(`/api/agent/payables/conceptos-islr?branch_id=${selectedBranchId}`)
					.then(async (r) => {
						const j = await r.json().catch(() => ({}));
						if (!r.ok || j.success === false) {
							recordErr(j.message || j.error || `Error del servidor (${r.status})`);
							return { data: [] };
						}
						return j;
					})
					.catch((e: any) => {
						recordErr(e?.message);
						return { data: [] };
					}),
				fetch(`/api/agent/tasa?branch_id=${selectedBranchId}`)
					.then(async (r) => {
						const j = await r.json().catch(() => ({}));
						if (!r.ok || j.success === false) {
							recordErr(j.message || j.error || `Error del servidor (${r.status})`);
							return { tasa: 1 };
						}
						return j;
					})
					.catch((e: any) => {
						recordErr(e?.message);
						return { tasa: 1 };
					}),
				agentClient
					? agentClient.request<any>('/documentos-compra/cuentas').catch((e: any) => ({ success: false, message: e?.message, data: [] }))
					: Promise.resolve({ data: [] })
			]);

			const ieErr = agentClient ? getAgentError(ctasIeRes) : null;
			recordErr(ieErr);

			cajas = cRes;
			cuentasBancarias = cbRes;
			bancos = bRes;
			tarjetasCredito = tRes;
			conceptosIslr = islrRes.data || [];
			cuentasIngrEgr = (ctasIeRes as any)?.data || [];
			defaultCtaEgreso = (ctasIeRes as any)?.default_egreso || '';
			unidadTributaria = islrRes.unidad_tributaria || 43;
			tabuladores = islrRes.tabuladores || [];
			if (tasaRes && Number(tasaRes.tasa || tasaRes.data?.tasa || 0) > 0) {
				activeRate = Number(tasaRes.tasa || tasaRes.data?.tasa);
			}
			if (!selectedBranch?.agent_url) {
				recordErr('La sucursal seleccionada no tiene un agente configurado.');
			}
			if (!errorMsg && firstCatalogError) {
				errorMsg = firstCatalogError;
			}
		} catch (err: any) {
			errorMsg = `Error al cargar catálogos desde el agente: ${err.message}`;
		}
	}

	return {
		title: 'Registrar Pago a Proveedor',
		branches: allowedBranches,
		selectedBranchId,
		cajas,
		cuentasBancarias,
		bancos,
		tarjetasCredito,
		conceptosIslr,
		cuentasIngrEgr,
		defaultCtaEgreso,
		unidadTributaria,
		tabuladores,
		activeRate,
		error: errorMsg || null
	};
});
