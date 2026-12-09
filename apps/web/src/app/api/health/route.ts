import { NextResponse } from 'next/server';
import { configStatus, isDemoServer } from '@/server/env';
import { supabaseAdmin } from '@/server/supabase';
import { feedStatus } from '@/server/market';
import { hasRealEngine } from '@/lib/engine-bridge';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Data source status per feed + which pieces of config are present (booleans only). */
export async function GET() {
  const now = Date.now();
  const config = configStatus();
  const base = { now, engine: hasRealEngine() ? 'kz-engine' : 'fallback', config };
  if (isDemoServer()) return NextResponse.json({ ok: true, mode: 'demo', ...base, feeds: null });
  if (!config.serviceRole) return NextResponse.json({ ok: false, mode: 'live', ...base, feeds: null, error: 'SUPABASE_SERVICE_ROLE_KEY missing' });
  try {
    const feeds = await feedStatus(supabaseAdmin(), now);
    return NextResponse.json({ ok: true, mode: 'live', ...base, feeds }, { headers: { 'cache-control': 'no-store' } });
  } catch (e) {
    return NextResponse.json({ ok: false, mode: 'live', ...base, feeds: null, error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}
