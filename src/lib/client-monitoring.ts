type ClientErrorOptions = {
  source?: string;
  componentStack?: string | null;
};

type ClientErrorPayload = {
  name: string;
  message: string;
  source: string;
  stack?: string;
  digest?: string;
  path?: string;
  componentStack?: string;
};

const DEDUPE_WINDOW_MS = 10_000;
const MAX_RECENT_ERRORS = 20;
const MAX_IN_FLIGHT = 4;
const MAX_MESSAGE = 500;
const MAX_STACK = 5000;
const MAX_COMPONENT_STACK = 2000;
const recentErrors = new Map<string, number>();
let inFlight = 0;

function slice(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const trimmed = value.trim();
  return trimmed.length > maxLength ? `${trimmed.slice(0, maxLength - 1)}…` : trimmed;
}

function readError(error: unknown): { name: string; message: string; stack?: string; digest?: string } {
  if (error instanceof Error) {
    const rawDigest = (error as Error & { digest?: unknown }).digest;
    const digest = typeof rawDigest === 'string' ? rawDigest : undefined;
    return { name: error.name || 'Error', message: error.message || 'Unknown error', stack: error.stack, digest };
  }
  if (typeof error === 'string') return { name: 'Error', message: error || 'Unknown error' };
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    return {
      name: typeof record.name === 'string' && record.name ? record.name : 'Error',
      message: typeof record.message === 'string' && record.message ? record.message : 'Unknown error',
      stack: typeof record.stack === 'string' ? record.stack : undefined,
      digest: typeof record.digest === 'string' ? record.digest : undefined,
    };
  }
  return { name: 'Error', message: 'Unknown error' };
}

export function buildClientErrorPayload(
  error: unknown,
  options: ClientErrorOptions = {},
  pathname?: string,
): ClientErrorPayload {
  const info = readError(error);
  const path = typeof pathname === 'string' ? pathname.split(/[?#]/, 1)[0] : undefined;
  const stack = slice(info.stack, MAX_STACK);
  const componentStack = slice(options.componentStack ?? undefined, MAX_COMPONENT_STACK);
  const digest = slice(info.digest, 100);
  return {
    name: slice(info.name, 100) ?? 'Error',
    message: slice(info.message, MAX_MESSAGE) ?? 'Unknown error',
    source: slice(options.source, 40) ?? 'client',
    ...(stack ? { stack } : {}),
    ...(digest ? { digest } : {}),
    ...(path ? { path: slice(path, 240) } : {}),
    ...(componentStack ? { componentStack } : {}),
  };
}

export function reportClientError(error: unknown, options: ClientErrorOptions = {}): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return;
  try {
    const payload = buildClientErrorPayload(error, options, window.location.pathname);
    const key = `${payload.name}:${payload.message}`;
    const now = Date.now();
    for (const [seenKey, seenAt] of recentErrors) {
      if (now - seenAt > DEDUPE_WINDOW_MS) recentErrors.delete(seenKey);
    }
    if (recentErrors.has(key)) return;
    recentErrors.set(key, now);
    while (recentErrors.size > MAX_RECENT_ERRORS) {
      const oldest = recentErrors.keys().next().value;
      if (oldest === undefined) break;
      recentErrors.delete(oldest);
    }
    if (inFlight >= MAX_IN_FLIGHT) return;
    inFlight += 1;
    void fetch('/api/client-errors', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'same-origin',
      keepalive: true,
    })
      .catch(() => undefined)
      .finally(() => {
        inFlight = Math.max(0, inFlight - 1);
      });
  } catch {
    return;
  }
}
