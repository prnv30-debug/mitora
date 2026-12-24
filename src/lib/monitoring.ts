type SentryDsn = {
  dsn: string;
  publicKey: string;
  projectId: string;
  envelopeUrl: string;
};

export type MonitoringContext = {
  source?: string;
  routePath?: string;
  method?: string;
  routerKind?: string;
  routeType?: string;
  renderSource?: string;
  digest?: string;
  componentStack?: string;
  extra?: Record<string, unknown>;
};

export type ClientErrorReport = {
  name: string;
  message: string;
  source: string;
  stack?: string;
  digest?: string;
  path?: string;
  componentStack?: string;
};

const MAX_MESSAGE = 500;
const MAX_NAME = 100;
const MAX_STACK = 5000;
const MAX_COMPONENT_STACK = 2000;
const MAX_EXTRA_VALUE = 500;
const MONITOR_TIMEOUT_MS = 2500;

function truncate(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value;
  return `${value.slice(0, Math.max(0, maxLength - 1))}…`;
}

export function parseSentryDsn(input: string | null | undefined): SentryDsn | null {
  if (!input) return null;
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || !url.username || url.password || url.search || url.hash) {
    return null;
  }
  if (!/^[A-Za-z0-9_-]{8,}$/.test(url.username)) return null;
  const segments = url.pathname.split('/').filter(Boolean);
  const projectId = segments.pop();
  if (!projectId || !/^\d+$/.test(projectId)) return null;
  const prefix = segments.length ? `/${segments.map((part) => encodeURIComponent(part)).join('/')}` : '';
  return {
    dsn: url.toString(),
    publicKey: url.username,
    projectId,
    envelopeUrl: `${url.origin}${prefix}/api/${projectId}/envelope/`,
  };
}

export function sanitizeMonitoringText(input: unknown, maxLength = 1000): string {
  if (typeof input !== 'string') return '';
  const cleaned = input
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ')
    .replace(/\b(https?:\/\/)[^\s/@]+@/gi, '$1[redacted]@')
    .replace(/\bAuthorization\s*[:=]\s*(?:(?:Bearer|Basic)\s+)?[^\s,;'"&]+/gi, 'Authorization=[redacted]')
    .replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 [redacted]')
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[email]')
    .replace(/([?&][A-Za-z0-9_.-]+)=([^&#\s]*)/g, '$1=[redacted]')
    .replace(
      /\b(password|passwd|pwd|secret|token|authorization|cookie|session|otp|totp|recovery|code|api[_-]?key)\b(\s*[:=]\s*)(["']?)[^\s,;'"&]+/gi,
      '$1$2$3[redacted]',
    );
  return truncate(cleaned.trim(), Math.max(1, maxLength));
}

function cleanPath(input: unknown): string {
  if (typeof input !== 'string') return '';
  const path = input.trim().split(/[?#]/, 1)[0] ?? '';
  return truncate(sanitizeMonitoringText(path, 240), 240);
}

function cleanTagValue(input: unknown, maxLength = 200): string {
  return sanitizeMonitoringText(input, maxLength).replace(/\s+/g, ' ');
}

function newEventId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function readError(error: unknown): { name: string; message: string; stack?: string; digest?: string } {
  if (error instanceof Error) {
    const rawDigest = (error as Error & { digest?: unknown }).digest;
    const digest = typeof rawDigest === 'string' ? rawDigest : undefined;
    return { name: error.name, message: error.message, stack: error.stack, digest };
  }
  if (typeof error === 'string') return { name: 'Error', message: error };
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    return {
      name: typeof record.name === 'string' ? record.name : 'Error',
      message: typeof record.message === 'string' ? record.message : 'Unknown error',
      stack: typeof record.stack === 'string' ? record.stack : undefined,
      digest: typeof record.digest === 'string' ? record.digest : undefined,
    };
  }
  return { name: 'Error', message: 'Unknown error' };
}

function addTag(tags: Record<string, string>, key: string, value: unknown, maxLength = 200): void {
  if (typeof value !== 'string' || Object.keys(tags).length >= 12) return;
  const cleaned = cleanTagValue(value, maxLength);
  if (cleaned) tags[key] = cleaned;
}

function buildEvent(error: unknown, context: MonitoringContext): Record<string, unknown> {
  const info = readError(error);
  const name = truncate(sanitizeMonitoringText(info.name, MAX_NAME) || 'Error', MAX_NAME);
  const message = truncate(sanitizeMonitoringText(info.message, MAX_MESSAGE) || 'Unknown error', MAX_MESSAGE);
  const stack = info.stack ? truncate(sanitizeMonitoringText(info.stack, MAX_STACK), MAX_STACK) : '';
  const digest = truncate(sanitizeMonitoringText(info.digest ?? context.digest ?? '', 100), 100);
  const componentStack = context.componentStack
    ? truncate(sanitizeMonitoringText(context.componentStack, MAX_COMPONENT_STACK), MAX_COMPONENT_STACK)
    : '';
  const routePath = cleanPath(context.routePath);
  const source = context.source ?? 'server';

  const tags: Record<string, string> = {};
  addTag(tags, 'source', source, 40);
  addTag(tags, 'method', context.method?.toUpperCase(), 16);
  addTag(tags, 'router_kind', context.routerKind, 40);
  addTag(tags, 'route_type', context.routeType, 40);
  addTag(tags, 'render_source', context.renderSource, 60);

  const extra: Record<string, string | number | boolean> = {};
  if (stack) extra.stack = stack;
  if (digest) extra.digest = digest;
  if (componentStack) extra.componentStack = componentStack;
  for (const [key, value] of Object.entries(context.extra ?? {})) {
    if (Object.keys(extra).length >= 10) break;
    if (!/^[A-Za-z0-9_.-]{1,40}$/.test(key) || key in extra) continue;
    if (typeof value === 'string') {
      const cleaned = sanitizeMonitoringText(value, MAX_EXTRA_VALUE);
      if (cleaned) extra[key] = cleaned;
    } else if (typeof value === 'number' && Number.isFinite(value)) {
      extra[key] = value;
    } else if (typeof value === 'boolean') {
      extra[key] = value;
    }
  }

  const environment = process.env.VERCEL_ENV?.trim() || process.env.NODE_ENV || 'production';
  return {
    event_id: newEventId(),
    timestamp: new Date().toISOString(),
    platform: 'javascript',
    level: 'error',
    environment: cleanTagValue(environment, 40) || 'production',
    transaction: routePath || sanitizeMonitoringText(source, 200) || 'server',
    exception: { values: [{ type: name, value: message }] },
    tags,
    extra,
  };
}

function buildEnvelope(parsed: SentryDsn, event: Record<string, unknown>): string {
  const header = {
    event_id: event.event_id,
    dsn: parsed.dsn,
    sent_at: new Date().toISOString(),
  };
  return `${JSON.stringify(header)}\n${JSON.stringify({ type: 'event' })}\n${JSON.stringify(event)}\n`;
}

async function sendEnvelope(envelope: string, parsed: SentryDsn): Promise<void> {
  try {
    await fetch(parsed.envelopeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-sentry-envelope',
        'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=mitora/1.0, sentry_key=${parsed.publicKey}`,
      },
      body: envelope,
      cache: 'no-store',
      signal: AbortSignal.timeout(MONITOR_TIMEOUT_MS),
    });
  } catch {
    return;
  }
}

export function monitoringEnabled(): boolean {
  return parseSentryDsn(process.env.SENTRY_DSN) !== null;
}

export async function reportServerError(error: unknown, context: MonitoringContext = {}): Promise<void> {
  const parsed = parseSentryDsn(process.env.SENTRY_DSN);
  if (!parsed) return;
  await sendEnvelope(buildEnvelope(parsed, buildEvent(error, context)), parsed);
}

export function sanitizeClientErrorReport(input: unknown): ClientErrorReport | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const record = input as Record<string, unknown>;
  if (typeof record.message !== 'string' || !record.message.trim()) return null;
  const message = truncate(sanitizeMonitoringText(record.message, MAX_MESSAGE), MAX_MESSAGE);
  if (!message) return null;
  const field = (key: string, maxLength: number) => {
    const value = record[key];
    return typeof value === 'string' ? truncate(sanitizeMonitoringText(value, maxLength), maxLength) : '';
  };
  const name = field('name', MAX_NAME) || 'Error';
  const source = field('source', 40) || 'client';
  const stack = field('stack', MAX_STACK);
  const digest = field('digest', 100);
  const path = cleanPath(record.path);
  const componentStack = field('componentStack', MAX_COMPONENT_STACK);
  return {
    name,
    message,
    source,
    ...(stack ? { stack } : {}),
    ...(digest ? { digest } : {}),
    ...(path ? { path } : {}),
    ...(componentStack ? { componentStack } : {}),
  };
}

function buildClientEvent(report: ClientErrorReport): Record<string, unknown> {
  const tags: Record<string, string> = {};
  addTag(tags, 'source', report.source, 40);
  const extra: Record<string, string | number | boolean> = {};
  if (report.stack) extra.stack = report.stack;
  if (report.digest) extra.digest = report.digest;
  if (report.componentStack) extra.componentStack = report.componentStack;
  return {
    event_id: newEventId(),
    timestamp: new Date().toISOString(),
    platform: 'javascript',
    level: 'error',
    environment: cleanTagValue(process.env.VERCEL_ENV?.trim() || process.env.NODE_ENV || 'production', 40) || 'production',
    transaction: report.path || 'client',
    exception: { values: [{ type: report.name, value: report.message }] },
    tags,
    extra,
  };
}

export async function reportClientErrorReport(input: unknown): Promise<void> {
  const parsed = parseSentryDsn(process.env.SENTRY_DSN);
  if (!parsed) return;
  const report = sanitizeClientErrorReport(input);
  if (!report) return;
  await sendEnvelope(buildEnvelope(parsed, buildClientEvent(report)), parsed);
}
