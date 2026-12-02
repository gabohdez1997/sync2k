export const MIN_LABEL_QTY = 1;
export const MAX_LABEL_QTY = 50;

/**
 * Restringe la cantidad de etiquetas por artículo a un entero entre 1 y 50.
 */
export function clampLabelQty(raw: unknown): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n < MIN_LABEL_QTY) return MIN_LABEL_QTY;
  if (n > MAX_LABEL_QTY) return MAX_LABEL_QTY;
  return n;
}

/**
 * Parsea el parámetro query `qtys` (JSON `{ [co_art]: number }`) a un mapa normalizado.
 */
export function parseLabelQuantities(qtysParam: string | null): Map<string, number> {
  const map = new Map<string, number>();
  if (!qtysParam) return map;

  try {
    const parsed = JSON.parse(qtysParam);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return map;
    }
    for (const [k, v] of Object.entries(parsed)) {
      const code = String(k || '').trim().toUpperCase();
      if (!code) continue;
      map.set(code, clampLabelQty(v));
    }
  } catch {
    // Ignorar JSON malformado y usar cantidad por defecto (1)
  }

  return map;
}

/**
 * Expande cada artículo N veces consecutivas según el mapa de cantidades (1..50).
 */
export function expandArticlesByQuantity<T extends Record<string, any>>(
  articles: T[],
  qtyMap: Map<string, number>
): T[] {
  const expanded: T[] = [];
  for (const article of articles) {
    const code = String(article?.co_art || article?.codigo || article?.id || '')
      .trim()
      .toUpperCase();
    const qty = clampLabelQty(qtyMap.get(code) ?? MIN_LABEL_QTY);
    for (let i = 0; i < qty; i++) {
      expanded.push(article);
    }
  }
  return expanded;
}

