/**
 * Resuelve la URL pública de la imagen de un artículo compatible con modo Local (disco) y Cloud (Supabase Storage).
 */
export function resolveArticleImageUrl(
  campo7: string | null | undefined,
  options?: {
    isLocalMode?: boolean;
    supabaseUrl?: string | null;
    cacheBust?: string | number | null;
  }
): string {
  const clean = String(campo7 || '').trim();
  if (!clean) return '';

  const bustValue = options?.cacheBust;
  const appendBust = (url: string) => {
    if (!bustValue) return url;
    return `${url}${url.includes('?') ? '&' : '?'}t=${encodeURIComponent(String(bustValue))}`;
  };

  if (
    clean.startsWith('http://') ||
    clean.startsWith('https://') ||
    clean.startsWith('/') ||
    clean.startsWith('data:')
  ) {
    return appendBust(clean);
  }

  const supabaseBase = String(options?.supabaseUrl || '').trim().replace(/\/+$/, '');
  if (options?.isLocalMode || !supabaseBase) {
    const safeFile = clean.replace(/^\/+/, '');
    return appendBust(`/api/uploads/articulos/${encodeURIComponent(safeFile)}`);
  }

  return appendBust(`${supabaseBase}/storage/v1/object/public/articulos/${clean}`);
}
