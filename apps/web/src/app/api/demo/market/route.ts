import { NextResponse } from 'next/server';
import { isDemoServer } from '@/server/env';
import { loadDemoMarket } from '@/server/fixtures';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Demo-mode fixture market (404 → the client falls back to its generated market). */
export async function GET() {
  if (!isDemoServer()) return NextResponse.json({ error: 'Not in demo mode' }, { status: 404 });
  try {
    const m = await loadDemoMarket();
    if (!m) return NextResponse.json({ error: 'No fixtures available' }, { status: 404 });
    return NextResponse.json(m, { headers: { 'cache-control': 'public, max-age=300' } });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Fixture load failed' }, { status: 500 });
  }
}
