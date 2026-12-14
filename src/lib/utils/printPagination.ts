// src/lib/utils/printPagination.ts

export interface PrintPage<T> {
	items: T[];
	startIndex: number;
	showTotals: boolean;
	usedWeight: number;
	emptyRowsCount: number;
}

export interface TextColumnSpec {
	text: unknown;
	charsPerLine: number;
}

export interface PaginatePrintOptions<T> {
	/** Capacidad en unidades de fila (1 línea) para la última página que incluye totalizador/firmas. */
	capacityWithTotals: number;
	/** Capacidad en unidades de fila (1 línea) para páginas intermedias sin totalizador. */
	capacityWithoutTotals: number;
	/** Peso visual (en filas de 1 línea) de cada elemento. */
	getWeight: (item: T) => number;
	/**
	 * Cantidad mínima de ítems a reservar en la última página cuando todos los ítems restantes
	 * caben sin totales pero no caben con totales (evita páginas huérfanas con solo el totalizador
	 * sin desperdiciar media página anterior).
	 */
	minItemsOnLastPage?: number;
}

/**
 * Estima cuántas líneas visuales ocupa un texto dentro de una columna de ancho aproximado `charsPerLine`,
 * respetando saltos de línea explícitos y ajuste por palabras (word-wrap).
 */
export function estimateWrappedLines(text: unknown, charsPerLine: number): number {
	const raw = String(text ?? '').trim();
	if (!raw) return 1;

	const letters = raw.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/g) || [];
	const upperLetters = raw.match(/[A-ZÁÉÍÓÚÜÑ]/g) || [];
	const uppercaseRatio = letters.length > 0 ? upperLetters.length / letters.length : 0;
	const effectiveCharsPerLine = uppercaseRatio >= 0.6 ? charsPerLine * 0.8 : charsPerLine;

	const safeWidth = Math.max(10, Math.floor(effectiveCharsPerLine));
	let totalLines = 0;

	for (const paragraph of raw.split(/\r?\n/)) {
		const trimmed = paragraph.trim();
		if (!trimmed) {
			totalLines += 1;
			continue;
		}

		const words = trimmed.split(/\s+/);
		let currentLen = 0;
		let linesInPara = 1;

		for (const word of words) {
			if (word.length > safeWidth) {
				if (currentLen > 0) {
					linesInPara += 1;
					currentLen = 0;
				}
				const chunks = Math.ceil(word.length / safeWidth);
				linesInPara += chunks - 1;
				currentLen = word.length % safeWidth || safeWidth;
				continue;
			}

			if (currentLen === 0) {
				currentLen = word.length;
			} else if (currentLen + 1 + word.length <= safeWidth) {
				currentLen += 1 + word.length;
			} else {
				linesInPara += 1;
				currentLen = word.length;
			}
		}

		totalLines += linesInPara;
	}

	return Math.max(1, totalLines);
}

/**
 * Convierte un número de líneas visuales dentro de un `<tr>` en peso relativo de fila.
 * Cada línea adicional dentro de la misma celda añade ~65% de la altura de una fila de 1 línea
 * (el padding vertical y los bordes de la fila solo se pagan una vez).
 */
export function linesToRowWeight(lines: number, extraLineFactor = 0.68, baseWeight = 1): number {
	const safeLines = Math.max(1, lines);
	return baseWeight + (safeLines - 1) * extraLineFactor;
}

/**
 * Estima el peso visual de una fila con una o varias columnas de texto (toma la columna más alta).
 */
export function estimateRowWeight(
	columns: TextColumnSpec | TextColumnSpec[],
	options?: { extraLineFactor?: number; baseWeight?: number; extraLines?: number }
): number {
	const list = Array.isArray(columns) ? columns : [columns];
	let maxLines = 1;
	for (const col of list) {
		const lines = estimateWrappedLines(col.text, col.charsPerLine);
		if (lines > maxLines) maxLines = lines;
	}
	const totalLines = maxLines + (options?.extraLines || 0);
	return linesToRowWeight(
		totalLines,
		options?.extraLineFactor ?? 0.68,
		options?.baseWeight ?? 1
	);
}

/**
 * Pagina dinámicamente un listado de artículos/registros para impresión PDF:
 * - Considera el peso real (1, 2, 3+ líneas) de cada fila según su descripción.
 * - Llena al máximo las páginas intermedias (`capacityWithoutTotals`) sin cortes prematuros.
 * - Descuenta automáticamente el espacio del totalizador/firmas en la última página (`capacityWithTotals`).
 * - Evita páginas finales vacías solo con el totalizador moviendo únicamente los últimos
 *   `minItemsOnLastPage` registros cuando el bloque restante excede `capacityWithTotals`
 *   pero cabe en `capacityWithoutTotals`.
 */
export function paginatePrintItems<T>(
	items: T[],
	options: PaginatePrintOptions<T>
): PrintPage<T>[] {
	const capWithTotals = Math.max(1, options.capacityWithTotals - 2);
	const capWithoutTotals = Math.max(capWithTotals, options.capacityWithoutTotals - 2);
	const minTail = Math.max(1, options.minItemsOnLastPage ?? 2);

	if (!Array.isArray(items) || items.length === 0) {
		return [
			{
				items: [],
				startIndex: 0,
				showTotals: true,
				usedWeight: 0,
				emptyRowsCount: Math.floor(capWithTotals)
			}
		];
	}

	const weights = items.map((it) => Math.max(0.5, Number(options.getWeight(it)) || 1));
	const totalWeight = weights.reduce((acc, w) => acc + w, 0);

	// Caso 1: todo cabe cómodamente en una sola página con totalizador
	if (totalWeight <= capWithTotals) {
		return [
			{
				items: [...items],
				startIndex: 0,
				showTotals: true,
				usedWeight: totalWeight,
				emptyRowsCount: Math.max(0, Math.floor(capWithTotals - totalWeight))
			}
		];
	}

	const pages: PrintPage<T>[] = [];
	let idx = 0;

	while (idx < items.length) {
		let remWeight = 0;
		for (let k = idx; k < items.length; k++) remWeight += weights[k];

		// Si todo lo que queda cabe en la última página junto al totalizador, cerramos aquí
		if (remWeight <= capWithTotals) {
			pages.push({
				items: items.slice(idx),
				startIndex: idx,
				showTotals: true,
				usedWeight: remWeight,
				emptyRowsCount: Math.max(0, Math.floor(capWithTotals - remWeight))
			});
			idx = items.length;
			break;
		}

		// Llenar la página intermedia al máximo hasta `capWithoutTotals`
		const pageStart = idx;
		let currentWeight = 0;
		let endIdx = idx;

		while (endIdx < items.length) {
			const nextW = weights[endIdx];
			if (endIdx > pageStart && currentWeight + nextW > capWithoutTotals) {
				break;
			}
			currentWeight += nextW;
			endIdx++;
		}

		// Si llenar al máximo consumió TODOS los ítems restantes (remWeight > capWithTotals && <= capWithoutTotals),
		// dejamos una cola mínima de ítems para acompañar al totalizador en la última página
		// (evitando una página final con tabla vacía y manteniendo esta página ~85-92% llena).
		if (endIdx === items.length && endIdx - pageStart > 1) {
			let tailCount = 0;
			let tailWeight = 0;
			while (
				endIdx - pageStart > 1 &&
				tailCount < minTail &&
				tailWeight + weights[endIdx - 1] <= capWithTotals
			) {
				endIdx--;
				currentWeight -= weights[endIdx];
				tailWeight += weights[endIdx];
				tailCount++;
			}
		}

		pages.push({
			items: items.slice(pageStart, endIdx),
			startIndex: pageStart,
			showTotals: false,
			usedWeight: currentWeight,
			emptyRowsCount: Math.max(0, Math.floor(capWithoutTotals - currentWeight))
		});

		idx = endIdx;
	}

	// Respaldo de seguridad: garantizar que la última página siempre muestre el totalizador
	if (pages.length > 0 && !pages[pages.length - 1].showTotals) {
		pages.push({
			items: [],
			startIndex: items.length,
			showTotals: true,
			usedWeight: 0,
			emptyRowsCount: Math.floor(capWithTotals)
		});
	}

	return pages;
}
