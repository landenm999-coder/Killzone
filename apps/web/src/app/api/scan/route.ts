import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { runScan } from '@/server/scan';
import { supabaseAdmin } from '@/server/supabase';
import { errorResponse, safeEqual } from '@/server/http';
import { serverEnv, isDemoServer } from '@/server/env';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 10;

const Body = z.object({ force: z.boolean().optional() }).partial();

/** Scanner tick, called every minute by pg_cron + pg_net with header x-scan-secret. */
export async function POST(req: NextRequest) {
  try {
    if (isDemoServer()) return NextResponse.json({ error: 'Scanner is disabled in demo mode' }, { status: 503 });
    const header = req.headers.get('x-scan-secret') ?? req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
    if (!header) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    if (serverEnv.scanSecret) {
      if (!safeEqual(header, serverEnv.scanSecret)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    } else {
      // The secret lives only in the database (generated there, relayed by pg_cron); ask it.
      const { data, error } = await supabaseAdmin().rpc('kz_check_scan_secret', { p_secret: header });
      if (error) throw error;
      if (data !== true) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const text = await req.text();
    const body = Body.parse(text ? JSON.parse(text) : {});
    const result = await runScan(supabaseAdmin(), { force: body.force });
    return NextResponse.json(result, { status: result.ok || result.skipped ? 200 : 207 });
  } catch (e) {
    return errorResponse(e);
  }
}
