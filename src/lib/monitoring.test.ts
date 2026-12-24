import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  monitoringEnabled,
  parseSentryDsn,
  reportClientErrorReport,
  reportServerError,
  sanitizeClientErrorReport,
  sanitizeMonitoringText,
} from './monitoring.ts';

async function withMonitoringEnv(
  dsn: string | undefined,
  fn: (calls: Array<{ url: string; init?: RequestInit }>) => Promise<void>,
  fetchImpl?: typeof fetch,
): Promise<void> {
  const previousDsn = process.env.SENTRY_DSN;
  const previousFetch = globalThis.fetch;
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  if (dsn === undefined) delete process.env.SENTRY_DSN;
  else process.env.SENTRY_DSN = dsn;
  globalThis.fetch = fetchImpl ?? (async (input, init) => {
    calls.push({ url: String(input), init });
    return new Response(null, { status: 200 });
  });
  try {
    await fn(calls);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousDsn === undefined) delete process.env.SENTRY_DSN;
    else process.env.SENTRY_DSN = previousDsn;
  }
}

test('parseSentryDsn validates standard and path-prefixed DSNs', () => {
  const standard = parseSentryDsn('https://abc12345@o123.ingest.sentry.io/456');
  assert.equal(standard?.publicKey, 'abc12345');
  assert.equal(standard?.projectId, '456');
  assert.equal(standard?.envelopeUrl, 'https://o123.ingest.sentry.io/api/456/envelope/');

  const prefixed = parseSentryDsn('https://abcdefgh@sentry.example.com/team/789');
  assert.equal(prefixed?.envelopeUrl, 'https://sentry.example.com/team/api/789/envelope/');

  assert.equal(parseSentryDsn('http://abc12345@o123.ingest.sentry.io/456'), null);
  assert.equal(parseSentryDsn('https://o123.ingest.sentry.io/456'), null);
  assert.equal(parseSentryDsn('https://short@o123.ingest.sentry.io/456'), null);
  assert.equal(parseSentryDsn('https://abc12345@o123.ingest.sentry.io/project'), null);
  assert.equal(parseSentryDsn('https://abc12345@o123.ingest.sentry.io/456?x=1'), null);
  assert.equal(parseSentryDsn(''), null);
});

test('sanitizeMonitoringText redacts credentials, PII, and query values', () => {
  const text = sanitizeMonitoringText(
    'alice@example.com used Authorization: Basic dXNlcjpwYXNz and Bearer abcdef123456 at https://key@example.com/path?token=querysecret&page=2 password=hunter2 token: xyz code=123456 cookie=sessionsecret',
    1000,
  );
  assert.ok(text.includes('[email]'));
  assert.ok(text.includes('Authorization=[redacted]'));
  assert.ok(text.includes('Bearer [redacted]'));
  assert.ok(text.includes('https://[redacted]@example.com/path?token=[redacted]&page=[redacted]'));
  assert.ok(!text.includes('alice@example.com'));
  assert.ok(!text.includes('dXNlcjpwYXNz'));
  assert.ok(!text.includes('abcdef123456'));
  assert.ok(!text.includes('hunter2'));
  assert.ok(!text.includes('querysecret'));
  assert.ok(!text.includes('123456'));
  assert.ok(!text.includes('sessionsecret'));
  assert.equal(sanitizeMonitoringText('a\u0000b'), 'a b');
  assert.equal(sanitizeMonitoringText('abcdef', 4), 'abc…');
  assert.equal(sanitizeMonitoringText(null), '');
});

test('sanitizeClientErrorReport validates, truncates, and strips path queries', () => {
  const report = sanitizeClientErrorReport({
    name: 'TypeError',
    message: 'Failed for alice@example.com with Bearer abcdef123456',
    stack: `Error: ${'x'.repeat(6000)}`,
    source: 'window-error',
    path: '/settings?token=querysecret#fragment',
    digest: 'digest-1',
    componentStack: 'in SettingsPage',
  });
  assert.equal(report?.name, 'TypeError');
  assert.ok(report?.message.includes('[email]'));
  assert.ok(report?.message.includes('Bearer [redacted]'));
  assert.equal(report?.path, '/settings');
  assert.ok(!report?.message.includes('alice@example.com'));
  assert.ok(!report?.message.includes('abcdef123456'));
  assert.ok(!report?.stack?.includes('querysecret'));
  assert.ok((report?.stack?.length ?? 0) <= 5000);
  assert.equal(report?.digest, 'digest-1');
  assert.equal(report?.componentStack, 'in SettingsPage');

  assert.equal(sanitizeClientErrorReport(null), null);
  assert.equal(sanitizeClientErrorReport([]), null);
  assert.equal(sanitizeClientErrorReport({ message: '' }), null);
  assert.equal(sanitizeClientErrorReport({ message: 42 }), null);
  const fallback = sanitizeClientErrorReport({ message: 'boom' });
  assert.equal(fallback?.name, 'Error');
  assert.equal(fallback?.source, 'client');
});

test('monitoringEnabled and reporting are no-ops without a valid DSN', async () => {
  await withMonitoringEnv(undefined, async (calls) => {
    assert.equal(monitoringEnabled(), false);
    await reportServerError(new Error('boom'));
    await reportClientErrorReport({ message: 'boom' });
    assert.equal(calls.length, 0);
  });
  await withMonitoringEnv('https://invalid', async (calls) => {
    assert.equal(monitoringEnabled(), false);
    await reportServerError(new Error('boom'));
    assert.equal(calls.length, 0);
  });
});

test('reportServerError sends a redacted Sentry envelope', async () => {
  await withMonitoringEnv('https://abc12345@o123.ingest.sentry.io/456', async (calls) => {
    assert.equal(monitoringEnabled(), true);
    await reportServerError(new Error('boom for alice@example.com token=topsecret'), {
      source: 'next-request',
      routePath: '/settings?token=querysecret',
      method: 'post',
      routerKind: 'App Router',
      routeType: 'render',
      renderSource: 'server-rendering',
      extra: { safe: 'visible', secret: 'Bearer abcdef123456', count: 3, nested: {} },
    });
    assert.equal(calls.length, 1);
    const call = calls[0];
    assert.equal(call?.url, 'https://o123.ingest.sentry.io/api/456/envelope/');
    assert.equal(call?.init?.method, 'POST');
    assert.equal(call?.init?.cache, 'no-store');
    const headers = call?.init?.headers as Record<string, string>;
    assert.equal(headers['Content-Type'], 'application/x-sentry-envelope');
    assert.ok(headers['X-Sentry-Auth'].includes('sentry_key=abc12345'));
    assert.ok(call?.init?.signal instanceof AbortSignal);
    const lines = String(call?.init?.body).trim().split('\n');
    assert.equal(lines.length, 3);
    const envelope = JSON.parse(lines[0] ?? '{}') as { event_id: string; dsn: string };
    assert.equal(envelope.dsn, 'https://abc12345@o123.ingest.sentry.io/456');
    assert.deepEqual(JSON.parse(lines[1] ?? '{}'), { type: 'event' });
    const event = JSON.parse(lines[2] ?? '{}') as {
      event_id: string;
      transaction: string;
      tags: Record<string, string>;
      extra: Record<string, unknown>;
      exception: { values: Array<{ type: string; value: string }> };
      user?: unknown;
      request?: unknown;
    };
    assert.equal(event.event_id, envelope.event_id);
    assert.match(event.event_id, /^[0-9a-f]{32}$/);
    assert.equal(event.transaction, '/settings');
    assert.deepEqual(event.tags, {
      source: 'next-request',
      method: 'POST',
      router_kind: 'App Router',
      route_type: 'render',
      render_source: 'server-rendering',
    });
    assert.equal(event.exception.values[0]?.type, 'Error');
    assert.ok(event.exception.values[0]?.value.includes('[email]'));
    assert.ok(event.exception.values[0]?.value.includes('token=[redacted]'));
    assert.ok(!event.exception.values[0]?.value.includes('alice@example.com'));
    assert.ok(!event.exception.values[0]?.value.includes('topsecret'));
    assert.equal(event.extra.safe, 'visible');
    assert.equal(event.extra.secret, 'Bearer [redacted]');
    assert.equal(event.extra.count, 3);
    assert.equal(event.extra.nested, undefined);
    assert.ok(!JSON.stringify(event).includes('querysecret'));
    assert.ok(!JSON.stringify(event).includes('alice@example.com'));
    assert.equal(event.user, undefined);
    assert.equal(event.request, undefined);
  });
});

test('reportClientErrorReport sends a sanitized client envelope', async () => {
  await withMonitoringEnv('https://abc12345@o123.ingest.sentry.io/456', async (calls) => {
    await reportClientErrorReport({
      name: 'ChunkLoadError',
      message: 'Failed to load alice@example.com using Bearer abcdef123456',
      stack: 'ChunkLoadError: secret token=stacksecret\n    at load (/_next/static/chunk.js:1:1)',
      source: 'window-error',
      path: '/today?token=querysecret',
      componentStack: 'in TodayPage password=componentsecret',
      digest: 'digest-2',
    });
    assert.equal(calls.length, 1);
    const lines = String(calls[0]?.init?.body).trim().split('\n');
    const event = JSON.parse(lines[2] ?? '{}') as {
      transaction: string;
      tags: Record<string, string>;
      extra: Record<string, string>;
      exception: { values: Array<{ type: string; value: string }> };
    };
    assert.equal(event.transaction, '/today');
    assert.equal(event.tags.source, 'window-error');
    assert.equal(event.exception.values[0]?.type, 'ChunkLoadError');
    assert.ok(event.exception.values[0]?.value.includes('[email]'));
    assert.ok(event.extra.stack.includes('token=[redacted]'));
    assert.ok(event.extra.componentStack.includes('password=[redacted]'));
    assert.ok(!JSON.stringify(event).includes('alice@example.com'));
    assert.ok(!JSON.stringify(event).includes('abcdef123456'));
    assert.ok(!JSON.stringify(event).includes('stacksecret'));
    assert.ok(!JSON.stringify(event).includes('querysecret'));
    assert.ok(!JSON.stringify(event).includes('componentsecret'));
  });
});

test('reportServerError swallows monitoring transport failures', async () => {
  await withMonitoringEnv(
    'https://abc12345@o123.ingest.sentry.io/456',
    async () => {
      await assert.doesNotReject(() => reportServerError(new Error('transport failure')));
    },
    async () => {
      throw new TypeError('network down');
    },
  );
});
