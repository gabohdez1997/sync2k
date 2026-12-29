export interface ClientTaxLike {
	co_cli?: string | null;
	rif?: string | null;
	tipo_per?: string | null;
	sTipo_Per?: string | null;
	co_tab?: string | null;
	contrib?: boolean | number | string | null;
	bContrib?: boolean | number | string | null;
	contribuyente?: boolean | number | string | null;
	contribu_e?: boolean | number | string | null;
	bContribu_E?: boolean | number | string | null;
	porc_esp?: number | string | null;
	dePorc_Esp?: number | string | null;
	tip_cli?: string | null;
	des_tipo?: string | null;
}

function toBool(val: unknown): boolean {
	return (
		val === true ||
		val === 1 ||
		val === '1' ||
		String(val ?? '')
			.trim()
			.toLowerCase() === 'true'
	);
}

function normalizeTaxId(raw: string | null | undefined): string {
	return String(raw ?? '')
		.trim()
		.toUpperCase()
		.replace(/[\s.-]/g, '');
}

/**
 * Determina si un cliente es Persona Natural según su RIF/Cédula y tipo_per de Profit Plus.
 * - RIF con formato J/G/C + dígitos => Persona Jurídica / Ente Gubernamental / Comuna (NO es Persona Natural).
 * - RIF con formato V/E/P + dígitos o solo dígitos (Cédula) => Persona Natural.
 * - Si el RIF no es concluyente, se evalúa co_cli (si tiene formato RIF/Cédula) y finalmente tipo_per ('1' PNR, '2' PNNR).
 */
export function isPersonaNaturalClient(client: ClientTaxLike | null | undefined): boolean {
	if (!client) return false;

	const cleanRif = normalizeTaxId(client.rif);
	if (/^[JGC]\d{5,12}$/.test(cleanRif)) return false;
	if (/^[VEP]\d{5,12}$/.test(cleanRif)) return true;
	if (/^\d{5,12}$/.test(cleanRif)) return true;

	const cleanCoCli = normalizeTaxId(client.co_cli);
	if (/^[JGC]\d{5,12}$/.test(cleanCoCli)) return false;
	if (/^[VEP]\d{5,12}$/.test(cleanCoCli)) return true;

	const tp = String(client.sTipo_Per ?? client.tipo_per ?? '').trim();
	if (tp === '1' || tp === '2') return true;
	if (tp === '3' || tp === '4' || tp === '6') return false;

	if (/^\d{6,12}$/.test(cleanCoCli)) return true;
	return false;
}

/**
 * Infiere el código tipo_per sugerido en Profit Plus a partir de un RIF/Cédula:
 * - J/G/C => '3' (Persona Jurídica Domiciliada), respetando '4', '5' o '6' si ya estaban seleccionados.
 * - V/E/P o Cédula numérica => '1' (Persona Natural Residente), respetando '2' (PNNR) si ya estaba seleccionado.
 */
export function inferTipoPerFromRif(rif: string | null | undefined, currentTipoPer = '1'): string {
	const cleanRif = normalizeTaxId(rif);
	const current = String(currentTipoPer || '1').trim() || '1';

	if (/^[JGC]\d{5,12}$/.test(cleanRif)) {
		return current === '4' || current === '5' || current === '6' ? current : '3';
	}
	if (/^[VEP]\d{5,12}$/.test(cleanRif) || /^\d{5,12}$/.test(cleanRif)) {
		return current === '2' ? '2' : '1';
	}
	return current;
}

/**
 * Infiere el código de Tipo de Cliente (tip_cli en saTipoCliente) según la letra inicial del código o RIF:
 * - V / E / P (o numérico) => '01' (PERSONAL)
 * - J => '02' (JURIDICO)
 * - C => '03' (CONSEJO COMUNAL)
 * - G => '04' (GUBERNAMENTAL)
 */
export function inferTipCliFromRif(rifOrCode: string | null | undefined, fallback = '01'): string {
	const clean = normalizeTaxId(rifOrCode);
	if (!clean) return fallback;
	const first = clean.charAt(0);
	if (first === 'V' || first === 'E' || first === 'P' || /^\d+$/.test(clean)) return '01';
	if (first === 'J') return '02';
	if (first === 'C') return '03';
	if (first === 'G') return '04';
	return fallback;
}

export const inferTipCliFromCodeOrRif = inferTipCliFromRif;

/**
 * Determina si el cliente califica como Agente de Retención de IVA (Contribuyente Especial):
 * 1) NO es Persona Natural,
 * 2) Posee marca de Contribuyente Especial activa (contribu_e),
 * 3) Posee porcentaje de retención especial > 0 (ej. 75% o 100%).
 */
export function isContribuyenteEspecialClient(client: ClientTaxLike | null | undefined): boolean {
	if (!client) return false;
	if (isPersonaNaturalClient(client)) return false;
	const hasFlag = toBool(client.bContribu_E ?? client.contribu_e);
	const porc = Number(client.dePorc_Esp ?? client.porc_esp ?? 0) || 0;
	return hasFlag && porc > 0;
}

/**
 * Devuelve el porcentaje efectivo de retención de IVA del cliente (0 si no califica).
 */
export function getEffectivePorcEsp(client: ClientTaxLike | null | undefined): number {
	if (!isContribuyenteEspecialClient(client)) return 0;
	return Number(client?.dePorc_Esp ?? client?.porc_esp ?? 0) || 0;
}

/**
 * Determina si el cliente puede aplicar retención de ISLR sobre documentos fiscales (FACT / N/DB):
 * Exclusivamente Personas Jurídicas / Entes que sean Contribuyentes (contrib = true o contribu_e = true).
 * Nunca Personas Naturales ni Personas Jurídicas no contribuyentes.
 */
export function canClientRetainIslr(client: ClientTaxLike | null | undefined): boolean {
	if (!client) return false;
	if (isPersonaNaturalClient(client)) return false;
	const isContrib = toBool(client.bContrib ?? client.contrib ?? client.contribuyente);
	const isContribEspecial = toBool(client.bContribu_E ?? client.contribu_e);
	return isContrib || isContribEspecial;
}

/**
 * Determina si un cliente corresponde a un Ente Gubernamental:
 * - RIF o código de cliente inicia con 'G' (Gobierno / Entes Públicos).
 * - O tipo de cliente (tip_cli) es '04' (GUBERNAMENTAL en Profit Plus).
 * - O descripción de tipo incluye 'GUBERNAMENTAL'.
 */
export function isGubernamentalClient(client: ClientTaxLike | null | undefined): boolean {
	if (!client) return false;
	const cleanRif = normalizeTaxId(client.rif);
	if (cleanRif.startsWith('G')) return true;
	const cleanCoCli = normalizeTaxId(client.co_cli);
	if (cleanCoCli.startsWith('G')) return true;
	const tipCli = String(client.tip_cli ?? '').trim();
	if (tipCli === '04') return true;
	const desTipo = String(client.des_tipo ?? '').toUpperCase();
	if (desTipo.includes('GUBERNAMENTAL')) return true;
	return false;
}

export interface ServiceItemLike {
	co_art?: string | null;
	codigo?: string | null;
	co_lin?: string | null;
	co_subl?: string | null;
	art_des?: string | null;
	descripcion?: string | null;
}

export interface OrderIslrRetentionInfo {
	applies: boolean;
	porcIslr: number;
	serviceKind: 'flete' | 'corte' | null;
	serviceLabel: string;
}

export interface OrderItemizedIslrRetention {
	applies: boolean;
	hasFlete: boolean;
	fleteBase: number;
	retencionFlete: number;
	porcFlete: number;
	hasCorte: boolean;
	corteBase: number;
	retencionCorte: number;
	porcCorte: number;
	totalRetencionIslr: number;
}

/**
 * Determina si un renglón corresponde a servicio de Flete (sublínea 0901 / código 0901*).
 * El flete es el único servicio 09 exento de IVA y aplica 3% de retención ISLR.
 */
export function isFleteServiceItem(item: ServiceItemLike | null | undefined): boolean {
	if (!item) return false;
	const coArt = String(item.co_art ?? item.codigo ?? '')
		.trim()
		.toUpperCase();
	const coSubl = String(item.co_subl ?? '')
		.trim()
		.toUpperCase();
	const coLin = String(item.co_lin ?? '')
		.trim()
		.toUpperCase();
	const desc = String(item.art_des ?? item.descripcion ?? '')
		.trim()
		.toUpperCase();

	if (coSubl === '0901' || coArt.startsWith('0901') || coArt.startsWith('901001')) {
		return true;
	}
	if ((coArt.startsWith('09') || coLin === '09') && desc.includes('FLETE')) {
		return true;
	}
	return false;
}

/**
 * Determina si un renglón corresponde a Corte u otro servicio de línea 09 distinto de Flete (ej. 0902*).
 * Estos servicios sí llevan IVA (cuando el documento es fiscal) y aplican 2% de retención ISLR.
 */
export function isCorteOrService09Item(item: ServiceItemLike | null | undefined): boolean {
	if (!item || isFleteServiceItem(item)) return false;
	const coArt = String(item.co_art ?? item.codigo ?? '')
		.trim()
		.toUpperCase();
	const coSubl = String(item.co_subl ?? '')
		.trim()
		.toUpperCase();
	const coLin = String(item.co_lin ?? '')
		.trim()
		.toUpperCase();

	return (
		coArt.startsWith('09') ||
		coLin === '09' ||
		coSubl.startsWith('09') ||
		coArt.startsWith('902001') ||
		coArt.startsWith('902002')
	);
}

export interface IslrConceptLike {
	co_tab?: string | null;
	co_islr?: string | null;
	islr_des?: string | null;
	islr_deslarga?: string | null;
	porc_imp?: number | string | null;
	porc_ret?: number | string | null;
	sustraen?: number | string | null;
}

export interface IslrTabuladorLike {
	co_tab?: string | null;
	tab_des?: string | null;
	tipo_per?: string | null;
}

export interface ResolvedServiceIslrRates {
	coTab: string;
	porcFlete: number;
	porcBaseFlete: number;
	sustraenFleteBs: number;
	coIslrFlete: string;
	porcCorte: number;
	porcBaseCorte: number;
	sustraenCorteBs: number;
	coIslrCorte: string;
}

export interface TabuladorLookupContext {
	conceptosIslr?: IslrConceptLike[] | null;
	tabuladores?: IslrTabuladorLike[] | null;
	allowedConcepts?: string[] | null;
	tasa?: number | null;
}

/**
 * Resuelve el código de tabulador ISLR (saTabuladorIslr.co_tab) correspondiente al cliente:
 * 1) Usa `client.co_tab` si viene asignado y distinto de '0'.
 * 2) Resuelve `tipo_per` (del cliente o inferido desde RIF) y busca en `tabuladores` de BD.
 * 3) Fallback estándar Profit Plus: 1->5 (PNR), 2->6 (PNNR), 3->7 (PJD), 4->8 (PJND).
 */
export function resolveClientTabulador(
	client: ClientTaxLike | null | undefined,
	tabuladores?: IslrTabuladorLike[] | null
): string {
	const cleanTab = String(client?.co_tab ?? '').trim();
	if (cleanTab && cleanTab !== '0') return cleanTab;

	const rawTipoPer = String(client?.sTipo_Per ?? client?.tipo_per ?? '').trim();
	const effectiveTipoPer = rawTipoPer || inferTipoPerFromRif(client?.rif || client?.co_cli, '3');

	if (Array.isArray(tabuladores) && tabuladores.length > 0) {
		const found = tabuladores.find(
			(t) => String(t?.tipo_per ?? '').trim() === effectiveTipoPer
		);
		const foundTab = String(found?.co_tab ?? '').trim();
		if (foundTab) return foundTab;
	}

	if (effectiveTipoPer === '1') return '5';
	if (effectiveTipoPer === '2') return '6';
	if (effectiveTipoPer === '4') return '8';
	return '7';
}

function findMatchingIslrConcept(
	candidates: IslrConceptLike[],
	preferredCodes: string[],
	descMatch: (descUpper: string) => boolean
): IslrConceptLike | undefined {
	for (const code of preferredCodes) {
		const byCode = candidates.find(
			(c) => String(c?.co_islr ?? '').trim().toUpperCase() === code
		);
		if (byCode) return byCode;
	}
	return candidates.find((c) => {
		const desc = String(c?.islr_deslarga ?? c?.islr_des ?? '').trim().toUpperCase();
		return descMatch(desc);
	});
}

/**
 * Resuelve los porcentajes y sustraendo de retención ISLR para Flete y Corte
 * consultando los conceptos del tabulador del cliente cargados desde Profit Plus BD.
 */
export function resolveServiceIslrRatesFromTabulador(
	client: ClientTaxLike | null | undefined,
	conceptosIslr?: IslrConceptLike[] | null,
	tabuladores?: IslrTabuladorLike[] | null,
	allowedConcepts?: string[] | null
): ResolvedServiceIslrRates {
	const coTab = resolveClientTabulador(client, tabuladores);
	const allConcepts = Array.isArray(conceptosIslr) ? conceptosIslr : [];

	const byTab = allConcepts.filter((c) => String(c?.co_tab ?? '').trim() === coTab);
	const tabPool = byTab.length > 0 ? byTab : allConcepts;

	const normalizedAllowed = Array.isArray(allowedConcepts)
		? allowedConcepts.map((c) => String(c ?? '').trim().toUpperCase()).filter(Boolean)
		: [];
	const allowedInTab =
		normalizedAllowed.length > 0
			? tabPool.filter((c) =>
					normalizedAllowed.includes(String(c?.co_islr ?? '').trim().toUpperCase())
				)
			: [];
	const candidates = allowedInTab.length > 0 ? allowedInTab : tabPool;

	const fleteConcept = findMatchingIslrConcept(
		candidates,
		['072', '071'],
		(desc) => desc.includes('FLETE') || desc.includes('TRANSPORTE DE CARGA')
	);
	const corteConcept = findMatchingIslrConcept(
		candidates,
		['055', '054', '053', '083'],
		(desc) => !desc.includes('FLETE') && (desc.includes('CONTRATIST') || desc.includes('SERVICIO'))
	);

	const rawFletePorc = Number(fleteConcept?.porc_ret ?? 0);
	const rawCortePorc = Number(corteConcept?.porc_ret ?? 0);

	return {
		coTab,
		porcFlete: rawFletePorc > 0 ? rawFletePorc : 3,
		porcBaseFlete: Number(fleteConcept?.porc_imp ?? 100) || 100,
		sustraenFleteBs: Number(fleteConcept?.sustraen ?? 0) || 0,
		coIslrFlete: String(fleteConcept?.co_islr ?? '072').trim() || '072',
		porcCorte: rawCortePorc > 0 ? rawCortePorc : 2,
		porcBaseCorte: Number(corteConcept?.porc_imp ?? 100) || 100,
		sustraenCorteBs: Number(corteConcept?.sustraen ?? 0) || 0,
		coIslrCorte: String(corteConcept?.co_islr ?? '055').trim() || '055'
	};
}

/**
 * Evalúa si un pedido aplica retención de ISLR para clientes que retienen ISLR
 * (Contribuyentes Especiales y Contribuyentes Ordinarios Personas Jurídicas)
 * cuando incluye algún servicio cuyo código inicia por 09.
 */
export function getOrderServiceIslrInfo(
	client: ClientTaxLike | null | undefined,
	items: ServiceItemLike[] | null | undefined,
	isFiscalOrder = true,
	tabuladorData?: TabuladorLookupContext
): OrderIslrRetentionInfo {
	if (
		!isFiscalOrder ||
		!canClientRetainIslr(client) ||
		!Array.isArray(items) ||
		items.length === 0
	) {
		return { applies: false, porcIslr: 0, serviceKind: null, serviceLabel: '' };
	}

	let hasFlete = false;
	let hasCorte = false;

	for (const item of items) {
		if (isFleteServiceItem(item)) {
			hasFlete = true;
		} else if (isCorteOrService09Item(item)) {
			hasCorte = true;
		}
	}

	const rates = resolveServiceIslrRatesFromTabulador(
		client,
		tabuladorData?.conceptosIslr,
		tabuladorData?.tabuladores,
		tabuladorData?.allowedConcepts
	);

	if (hasFlete) {
		return { applies: true, porcIslr: rates.porcFlete, serviceKind: 'flete', serviceLabel: 'Flete' };
	}
	if (hasCorte) {
		return { applies: true, porcIslr: rates.porcCorte, serviceKind: 'corte', serviceLabel: 'Corte' };
	}

	return { applies: false, porcIslr: 0, serviceKind: null, serviceLabel: '' };
}

function computeIslrAmount(
	baseAmount: number,
	porcBase: number,
	porcRet: number,
	sustraendo = 0
): number {
	if (baseAmount <= 0 || porcRet <= 0) return 0;
	const baseImponible = baseAmount * ((porcBase || 100) / 100);
	const gross = baseImponible * (porcRet / 100);
	return Math.max(0, gross - Math.max(0, sustraendo));
}

/**
 * Calcula las retenciones de ISLR desglosadas por renglón de servicio usando el tabulador BD:
 * - Flete (0901*)
 * - Corte u otro servicio (0902*)
 * Aplica a Contribuyentes Especiales y Contribuyentes Ordinarios (Personas Jurídicas).
 * No aplica a bienes ni materiales (cemento, arena, etc.).
 */
export function calculateOrderServicesIslr(
	client: ClientTaxLike | null | undefined,
	itemsWithAmounts: Array<{ item: ServiceItemLike; baseAmount: number }> | null | undefined,
	isFiscalOrder = true,
	tabuladorData?: TabuladorLookupContext
): OrderItemizedIslrRetention {
	const rates = resolveServiceIslrRatesFromTabulador(
		client,
		tabuladorData?.conceptosIslr,
		tabuladorData?.tabuladores,
		tabuladorData?.allowedConcepts
	);

	if (
		!isFiscalOrder ||
		!canClientRetainIslr(client) ||
		!Array.isArray(itemsWithAmounts) ||
		itemsWithAmounts.length === 0
	) {
		return {
			applies: false,
			hasFlete: false,
			fleteBase: 0,
			retencionFlete: 0,
			porcFlete: rates.porcFlete,
			hasCorte: false,
			corteBase: 0,
			retencionCorte: 0,
			porcCorte: rates.porcCorte,
			totalRetencionIslr: 0,
		};
	}

	let fleteBase = 0;
	let corteBase = 0;

	for (const entry of itemsWithAmounts) {
		const it = entry?.item;
		const amt = Number(entry?.baseAmount || 0);
		if (amt <= 0) continue;

		if (isFleteServiceItem(it)) {
			fleteBase += amt;
		} else if (isCorteOrService09Item(it)) {
			corteBase += amt;
		}
	}

	const tasa = Number(tabuladorData?.tasa || 0);
	const sustraenFlete = tasa > 0 ? rates.sustraenFleteBs / tasa : 0;
	const sustraenCorte = tasa > 0 ? rates.sustraenCorteBs / tasa : 0;

	const retencionFlete = computeIslrAmount(
		fleteBase,
		rates.porcBaseFlete,
		rates.porcFlete,
		sustraenFlete
	);
	const retencionCorte = computeIslrAmount(
		corteBase,
		rates.porcBaseCorte,
		rates.porcCorte,
		sustraenCorte
	);
	const totalRetencionIslr = retencionFlete + retencionCorte;

	return {
		applies: totalRetencionIslr > 0,
		hasFlete: fleteBase > 0,
		fleteBase,
		retencionFlete,
		porcFlete: rates.porcFlete,
		hasCorte: corteBase > 0,
		corteBase,
		retencionCorte,
		porcCorte: rates.porcCorte,
		totalRetencionIslr,
	};
}

