import { protectLoad } from '$lib/server/permissions';
import { AgentClient, getAgentError } from '$lib/server/agent';
import { hasPermission } from '$lib/server/auth';
import { getActiveBranches } from '$lib/server/branches';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = protectLoad('cash_advances', async ({ url, locals, fetch }) => {
	const profile = (locals as any).profile;
	if (!profile) throw new Error('Perfil no cargado.');

	const canCreate = hasPermission(profile, 'cash_advances', 'create');
	if (!canCreate) {
		throw redirect(303, '/dashboard/cash/advances/history');
	}
	const profileAllowed = profile.allowed_branches || [];

	if (profileAllowed.length === 0) {
		return {
			title: 'Anticipos de Clientes',
			canCreate,
			branches: [],
			selectedBranchId: '',
			cajas: [],
			cuentasBancarias: [],
			bancos: [],
			tarjetasCredito: [],
			cuentasIngrEgr: [],
			defaultCtaIngreso: '',
			activeRate: 1,
			error: 'No tienes sucursales asignadas.'
		};
	}

	const dbBranches = await getActiveBranches(fetch).catch(() => []);
	const allowedBranches = profileAllowed.map((pb: any) => {
		const match = dbBranches.find((db: any) => db.id === pb.id);
		return match ? { ...pb, ...match } : pb;
	});

	const urlBranchId = url.searchParams.get('branch_id');
	const selectedBranch = urlBranchId
		? allowedBranches.find((b: any) => b.id === urlBranchId) || allowedBranches[0]
		: allowedBranches[0];
	const selectedBranchId = selectedBranch ? selectedBranch.id : '';

	let cajas: any[] = [];
	let cuentasBancarias: any[] = [];
	let bancos: any[] = [];
	let tarjetasCredito: any[] = [];
	let cuentasIngrEgr: any[] = [];
	let defaultCtaIngreso = '';
	let activeRate = 1;
	let errorMsg = '';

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
				? new AgentClient(
						{
							slug: selectedBranch.id,
							agent_url: selectedBranch.agent_url,
							agent_api_key: selectedBranch.agent_token
						},
						profile,
						fetch
					)
				: null;

			const [cRes, cbRes, bRes, tRes, tasaRes, ctasIeRes] = await Promise.all([
				fetchCatalog('cajas'),
				fetchCatalog('cuentas_bancarias'),
				fetchCatalog('bancos'),
				fetchCatalog('tarjetas_credito'),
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
					? agentClient
							.request<any>('/documentos-compra/cuentas')
							.catch((e: any) => ({ success: false, message: e?.message, data: [] }))
					: Promise.resolve({ data: [] })
			]);

			const ieErr = agentClient ? getAgentError(ctasIeRes) : null;
			recordErr(ieErr);

			cajas = cRes;
			cuentasBancarias = cbRes;
			bancos = bRes;
			tarjetasCredito = tRes;
			cuentasIngrEgr = (ctasIeRes as any)?.data || [];

			const configuredCta = String(
				selectedBranch?.sql_config?.profit_defaults?.default_cta_ingr_egr ||
					(selectedBranch as any)?.default_cta_ingr_egr ||
					''
			).trim();
			const findCta = (code: string) =>
				cuentasIngrEgr.find(
					(c: any) =>
						String(c.co_cta_ingr_egr || '')
							.trim()
							.toUpperCase() === code.toUpperCase()
				);
			const matchedConfigured = configuredCta ? findCta(configuredCta) : null;
			const matchedI001 = findCta('I-001');
			const firstIncomeLike = cuentasIngrEgr.find((c: any) =>
				String(c.co_cta_ingr_egr || '')
					.trim()
					.toUpperCase()
					.startsWith('I')
			);
			defaultCtaIngreso =
				(matchedConfigured?.co_cta_ingr_egr ||
					matchedI001?.co_cta_ingr_egr ||
					firstIncomeLike?.co_cta_ingr_egr ||
					cuentasIngrEgr[0]?.co_cta_ingr_egr ||
					configuredCta ||
					'').trim();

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
		title: 'Anticipos de Clientes',
		canCreate,
		branches: allowedBranches,
		selectedBranchId,
		cajas,
		cuentasBancarias,
		bancos,
		tarjetasCredito,
		cuentasIngrEgr,
		defaultCtaIngreso,
		activeRate,
		error: errorMsg || null
	};
});
