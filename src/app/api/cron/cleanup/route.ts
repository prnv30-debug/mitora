import { timingSafeEqual } from 'node:crypto';
import { NextResponse, type NextRequest } from 'next/server';
import { cleanupExpiredAuthData } from '@/lib/cleanup';

export const dynamic = 'force-dynamic';

function isAuthorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || !header) return false;
  const a = Buffer.from(header);
  const b = Buffer.from(`Bearer ${secret}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

// Called by Vercel Cron (GET with Authorization: Bearer $CRON_SECRET).
export async function GET(request: NextRequest) {
  if (!isAuthorized(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    const deleted = await cleanupExpiredAuthData();
    return NextResponse.json({ ok: true, deleted });
  } catch {
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
