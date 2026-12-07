import { toast } from 'svelte-sonner';

const DEFAULT_ERROR_MESSAGE = 'No se pudo establecer conexión con el servidor.';

const NETWORK_ERROR_PATTERNS: Array<{ pattern: RegExp; message: string }> = [
  {
    pattern: /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ENETUNREACH/i,
    message:
      'No se pudo conectar con el servidor o agente de la sucursal. Verifica que el servicio esté activo e intenta nuevamente.'
  },
  {
    pattern: /ETIMEDOUT|timeout|timed out|AbortError|aborted/i,
    message:
      'La solicitud tardó demasiado en responder. Verifica la conexión con la sucursal e intenta nuevamente.'
  },
  {
    pattern: /Failed to fetch|NetworkError|fetch failed|Load failed|ERR_NETWORK/i,
    message:
      'Error de red al comunicarse con el servidor. Verifica tu conexión a internet e intenta nuevamente.'
  }
];

/**
 * Extracts a clean, user-friendly error message from an unknown error payload.
 */
export function extractErrorMessage(
  err: unknown,
  fallback: string = DEFAULT_ERROR_MESSAGE
): string {
  let raw = '';

  if (typeof err === 'string') {
    raw = err.trim();
  } else if (err instanceof Error) {
    raw = (err.message || '').trim();
  } else if (err && typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    const candidate = obj.error ?? obj.message ?? obj.detail ?? obj.pgError ?? obj.loadError;
    if (typeof candidate === 'string') {
      raw = candidate.trim();
    } else if (candidate && typeof candidate === 'object') {
      return extractErrorMessage(candidate, fallback);
    }
  }

  if (!raw) {
    return fallback;
  }

  for (const entry of NETWORK_ERROR_PATTERNS) {
    if (entry.pattern.test(raw)) {
      return entry.message;
    }
  }

  return raw;
}

export interface NotifyErrorOptions {
  fallback?: string;
  id?: string;
  description?: string;
}

/**
 * Shows a deduplicated top-right error toast and returns the normalized message.
 * Safe to invoke during SSR (returns the message without calling toast).
 */
export function notifyError(err: unknown, options?: NotifyErrorOptions): string {
  const message = extractErrorMessage(err, options?.fallback);

  if (typeof window === 'undefined') {
    return message;
  }

  toast.error(message, {
    id: options?.id ?? `sync2k-err:${message}`,
    description: options?.description
  });

  return message;
}

/**
 * Shows a deduplicated warning toast.
 */
export function notifyWarning(message: string, id?: string): void {
  if (typeof window === 'undefined' || !message) {
    return;
  }

  toast.warning(message, {
    id: id ?? `sync2k-warn:${message}`
  });
}
