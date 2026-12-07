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

const CHUNK_ERROR_PATTERNS = [
  'Failed to fetch dynamically imported module',
  'Importing a module script failed',
  '_app/immutable',
  'ChunkLoadError'
];

const EXTENSION_PROTOCOL_PATTERN =
  /^(chrome-extension|moz-extension|safari-extension|safari-web-extension|edge-extension|extension):\/\//i;

const EXTENSION_STACK_PATTERN =
  /(chrome-extension|moz-extension|safari-extension|safari-web-extension|edge-extension):\/\//i;

const IGNORED_NOISE_PATTERNS: RegExp[] = [
  /^Script error\.?$/i,
  /ResizeObserver loop/i,
  /The user aborted a request|signal is aborted|The operation was aborted|Navigation aborted/i,
  /NotAllowedError|play\(\) failed because the user didn't interact/i,
  /Non-Error promise rejection/i,
  /Extension context invalidated/i,
  /The operation is insecure|Access is denied for this document/i
];

const IGNORED_STANDALONE_REJECTIONS = /^(cancel|cancelled|canceled|abort|aborted|dismissed|closed)$/i;

const JS_RUNTIME_ERROR_PATTERN =
  /^(TypeError|ReferenceError|RangeError|SyntaxError|URIError|EvalError)\b|Cannot read properties of|Cannot set properties of|is not defined|is not a function|Maximum call stack|Unexpected token/i;

const GLOBAL_ERROR_COOLDOWN_MS = 5000;

function isChunkLoadError(message: string): boolean {
  return Boolean(message && CHUNK_ERROR_PATTERNS.some((pattern) => message.includes(pattern)));
}

function isIgnoredGlobalError(message: string, err: unknown): boolean {
  if (!message) {
    return true;
  }

  if (
    (err instanceof Error && err.name === 'AbortError') ||
    (err && typeof err === 'object' && (err as { name?: unknown }).name === 'AbortError')
  ) {
    return true;
  }

  if (IGNORED_STANDALONE_REJECTIONS.test(message)) {
    return true;
  }

  if (IGNORED_NOISE_PATTERNS.some((pattern) => pattern.test(message))) {
    return true;
  }

  const stack =
    err instanceof Error
      ? err.stack || ''
      : err && typeof err === 'object' && typeof (err as { stack?: unknown }).stack === 'string'
        ? (err as { stack: string }).stack
        : '';

  if (stack && EXTENSION_STACK_PATTERN.test(stack)) {
    return true;
  }

  return false;
}

/**
 * Installs filtered global `error` and `unhandledrejection` listeners in the browser.
 * Handles chunk reload errors and surfaces unexpected runtime/network failures without false-positive noise.
 */
export function installGlobalErrorHandlers(): () => void {
  if (typeof window === 'undefined') {
    return () => {};
  }

  let lastGlobalErrorAt = 0;

  const reportGlobalError = (rawMessage: string, err: unknown) => {
    const now = Date.now();
    if (now - lastGlobalErrorAt < GLOBAL_ERROR_COOLDOWN_MS) {
      return;
    }
    lastGlobalErrorAt = now;

    console.error('[GlobalError]', err ?? rawMessage);

    if (NETWORK_ERROR_PATTERNS.some((entry) => entry.pattern.test(rawMessage))) {
      notifyError(rawMessage, { id: 'sync2k-global-net-err' });
      return;
    }

    if (
      err instanceof TypeError ||
      err instanceof ReferenceError ||
      err instanceof RangeError ||
      err instanceof SyntaxError ||
      err instanceof URIError ||
      JS_RUNTIME_ERROR_PATTERN.test(rawMessage)
    ) {
      toast.error('Ocurrió un error inesperado en la interfaz.', {
        id: 'sync2k-global-runtime-err',
        description: 'Intenta recargar la página. Si el problema persiste, repórtalo a soporte.'
      });
      return;
    }

    notifyError(err ?? rawMessage, {
      id: `sync2k-global-err:${extractErrorMessage(err ?? rawMessage)}`
    });
  };

  const handleWindowError = (event: ErrorEvent) => {
    if (!(event instanceof ErrorEvent)) {
      return;
    }

    const errObj = event.error;
    const rawMessage = (event.message || (errObj instanceof Error ? errObj.message : '') || '').trim();

    if (isChunkLoadError(rawMessage)) {
      console.warn('Nueva versión detectada en producción. Recargando aplicación...');
      window.location.reload();
      return;
    }

    if (event.filename) {
      if (EXTENSION_PROTOCOL_PATTERN.test(event.filename)) {
        return;
      }
      if (/^https?:\/\//i.test(event.filename) && !event.filename.startsWith(window.location.origin)) {
        return;
      }
    }

    if (isIgnoredGlobalError(rawMessage, errObj)) {
      return;
    }

    reportGlobalError(rawMessage, errObj);
  };

  const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
    const reason = event.reason;

    if (reason == null || typeof reason === 'boolean' || typeof reason === 'number') {
      return;
    }

    let rawMessage = '';
    if (typeof reason === 'string') {
      rawMessage = reason.trim();
    } else if (reason instanceof Error) {
      rawMessage = (reason.message || '').trim();
    } else if (typeof reason === 'object') {
      const obj = reason as Record<string, unknown>;
      const candidate = obj.error ?? obj.message ?? obj.detail;
      if (typeof candidate === 'string') {
        rawMessage = candidate.trim();
      } else {
        return;
      }
    } else {
      return;
    }

    if (isChunkLoadError(rawMessage)) {
      console.warn('Nueva versión detectada en producción. Recargando aplicación...');
      window.location.reload();
      return;
    }

    if (isIgnoredGlobalError(rawMessage, reason)) {
      return;
    }

    reportGlobalError(rawMessage, reason);
  };

  window.addEventListener('error', handleWindowError);
  window.addEventListener('unhandledrejection', handleUnhandledRejection);

  return () => {
    window.removeEventListener('error', handleWindowError);
    window.removeEventListener('unhandledrejection', handleUnhandledRejection);
  };
}
