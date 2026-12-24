import { NextResponse } from 'next/server';
import { clientIp, rateLimitDb } from '@/lib/rate-limit';
import { monitoringEnabled, reportClientErrorReport, sanitizeClientErrorReport } from '@/lib/monitoring';

const MAX_BODY_BYTES = 8192;

type JsonResult =
  | { ok: true; value: unknown }
  | { ok: false; status: number; error: string };

function sameOrigin(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return false;
  const origin = req.headers.get('origin');
  if (!origin) return true;
  const host = (req.headers.get('x-forwarded-host') ?? req.headers.get('host') ?? '').split(',')[0]?.trim();
  if (!host) return false;
  const forwardedProto = (req.headers.get('x-forwarded-proto') ?? '').split(',')[0]?.trim();
  const requestProto = forwardedProto || new URL(req.url).protocol.replace(':', '');
  try {
    const parsed = new URL(origin);
    return parsed.protocol === `${requestProto}:` && parsed.host === host;
  } catch {
    return false;
  }
}

function isJson(req: Request): boolean {
  return (req.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() === 'application/json';
}

async function readJson(req: Request, maxBytes: number): Promise<JsonResult> {
  const declared = Number(req.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, status: 413, error: 'body too large' };
  }
  if (!req.body) return { ok: false, status: 400, error: 'invalid json' };
  try {
    const reader = req.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        return { ok: false, status: 413, error: 'body too large' };
      }
      chunks.push(value);
    }
    return { ok: true, value: JSON.parse(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString('utf8')) };
  } catch {
    return { ok: false, status: 400, error: 'invalid json' };
  }
}

function tooMany(retryInSec: number): NextResponse {
  return NextResponse.json(
    { error: 'too many requests' },
    { status: 429, headers: { 'Retry-After': String(retryInSec) } },
  );
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  if (!isJson(req)) return NextResponse.json({ error: 'unsupported media type' }, { status: 415 });
  const parsedBody = await readJson(req, MAX_BODY_BYTES);
  if (!parsedBody.ok) return NextResponse.json({ error: parsedBody.error }, { status: parsedBody.status });
  const report = sanitizeClientErrorReport(parsedBody.value);
  if (!report) return NextResponse.json({ error: 'invalid error report' }, { status: 400 });
  if (!monitoringEnabled()) return new Response(null, { status: 204 });

  const rl = await rateLimitDb(`client-error:${await clientIp()}`, 20, 10 * 60);
  if (!rl.ok) return tooMany(rl.retryInSec);
  await reportClientErrorReport(report);
  return new Response(null, { status: 204 });
}
