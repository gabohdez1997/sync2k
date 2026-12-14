// src/lib/server/warehousePermissions.ts

/**
 * Obtiene la lista normalizada de códigos de almacén permitidos para el perfil.
 * Retorna `null` cuando el usuario no tiene restricción de almacenes (admin o lista vacía).
 */
export function getAllowedWarehouses(profile: any): string[] | null {
	if (!profile) return [];

	const isAdminRole =
		profile?.role === 'admin' ||
		(Array.isArray(profile?.roles) && profile.roles.includes('admin'));
	if (isAdminRole) return null;

	const raw = Array.isArray(profile?.allowed_warehouses) ? profile.allowed_warehouses : [];
	const normalized: string[] = Array.from(
		new Set<string>(raw.map((w: any) => String(w || '').trim()).filter(Boolean))
	);

	return normalized.length === 0 ? null : normalized;
}

/**
 * Verifica si un código de almacén está autorizado para el perfil.
 */
export function isWarehouseAllowed(profile: any, coAlma: unknown): boolean {
	const allowed = getAllowedWarehouses(profile);
	if (allowed === null) return true;

	const code = String(coAlma || '').trim();
	if (!code) return false;

	return allowed.includes(code);
}

/**
 * Filtra un arreglo de almacenes conservando únicamente los permitidos para el perfil.
 */
export function filterAllowedWarehouses<T>(profile: any, warehouses: T[]): T[] {
	if (!Array.isArray(warehouses)) return [];
	const allowed = getAllowedWarehouses(profile);
	if (allowed === null) return warehouses;

	return warehouses.filter((w: any) => {
		const code = String(w?.co_alma ?? w?.id ?? w?.warehouse_id ?? '').trim();
		return code ? allowed.includes(code) : false;
	});
}

/**
 * Valida una lista de códigos de almacén. Devuelve un mensaje de error si alguno
 * no está autorizado, o `null` si todos son válidos.
 */
export function assertWarehousesAllowed(profile: any, codes: unknown[]): string | null {
	const allowed = getAllowedWarehouses(profile);
	if (allowed === null) return null;

	for (const rawCode of codes || []) {
		const code = String(rawCode || '').trim();
		if (!code) continue;
		if (!allowed.includes(code)) {
			return `No tienes permiso para operar en el almacén "${code}".`;
		}
	}

	return null;
}

/**
 * Filtra la disponibilidad por almacén (`disponibilidad` y `almacenes`) de artículos
 * y recalcula sus totales de stock para no exponer existencias de almacenes restringidos.
 */
export function filterArticleAvailability(
	profile: any,
	items: any[],
	options?: { dropIfEmpty?: boolean }
): any[] {
	if (!Array.isArray(items)) return [];
	const allowed = getAllowedWarehouses(profile);
	if (allowed === null) return items;

	const dropIfEmpty = Boolean(options?.dropIfEmpty);
	const filtered: any[] = [];

	for (const item of items) {
		if (!item || typeof item !== 'object') continue;

		const hasDispo = Array.isArray(item.disponibilidad);
		const hasAlms = Array.isArray(item.almacenes);

		const newDispo = hasDispo
			? item.disponibilidad.filter((d: any) => {
					const code = String(d?.co_alma ?? d?.id ?? d?.warehouse_id ?? '').trim();
					return code ? allowed.includes(code) : false;
				})
			: undefined;

		const newAlms = hasAlms
			? item.almacenes.filter((a: any) => {
					const code = String(a?.co_alma ?? a?.id ?? a?.warehouse_id ?? '').trim();
					return code ? allowed.includes(code) : false;
				})
			: undefined;

		const isService = String(item?.tipo || '').trim().toUpperCase() === 'S';

		if (dropIfEmpty && !isService) {
			const hasStockDispo =
				Array.isArray(newDispo) && newDispo.some((d: any) => Number(d?.stock ?? d?.stock_disp ?? 0) > 0);
			const hasStockAlms =
				Array.isArray(newAlms) && newAlms.some((a: any) => Number(a?.stock_disp ?? a?.stock_act ?? a?.stock ?? 0) > 0);

			if (!hasStockDispo && !hasStockAlms) {
				continue;
			}
		}

		const nextItem: any = { ...item };
		if (hasDispo) nextItem.disponibilidad = newDispo;
		if (hasAlms) nextItem.almacenes = newAlms;

		const sourceList = (newDispo && newDispo.length > 0 ? newDispo : newAlms) || [];
		if (hasDispo || hasAlms) {
			const sumStock = sourceList.reduce(
				(acc: number, entry: any) => acc + (Number(entry?.stock ?? entry?.stock_disp ?? 0) || 0),
				0
			);
			const sumAct = sourceList.reduce(
				(acc: number, entry: any) => acc + (Number(entry?.stock_act ?? entry?.stock ?? 0) || 0),
				0
			);
			const sumCom = sourceList.reduce(
				(acc: number, entry: any) => acc + (Number(entry?.stock_com ?? 0) || 0),
				0
			);

			if ('stock_total' in nextItem) nextItem.stock_total = sumStock;
			if ('stock_act' in nextItem) nextItem.stock_act = sumAct;
			if ('stock_total_act' in nextItem) nextItem.stock_total_act = sumAct;
			if ('stock_total_com' in nextItem) nextItem.stock_total_com = sumCom;
			if ('stock_disponible' in nextItem) nextItem.stock_disponible = sumStock;
		}

		filtered.push(nextItem);
	}

	return filtered;
}
