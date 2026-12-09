import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { resampleBars, DAY, MINUTE } from '@kz/data';
import { requireUser, supabaseAdmin } from '@/server/supabase';
import { errorResponse } from '@/server/http';
import { refreshFeed, rootBars, ROOT_FEED } from '@/server/market';
import { serverEnv, isDemoServer } from '@/server/env';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 10;

const Query = z.object({
  root: z.enum(['NQ', 'ES']),
  tf: z.enum(['1m', '5m', '15m', '1h', '4h', '1d']).default('1m'),
  from: z.coerce.number().int().nonnegative(),
  to: z.coerce.number().int().positive(),
}).refine((q) => q.to > q.from, 'to must be after from').refine((q) => q.to - q.from <= 31 * DAY, 'range is limited to 31 days');

/** Merged bars for a root: delayed futures + synthetic tail from proxies. */
export async function GET(req: NextRequest) {
  try {
    if (isDemoServer()) return NextResponse.json({ error: 'Demo mode: bars come from the replay' }, { status: 404 });
    const q = Query.parse(Object.fromEntries(req.nextUrl.searchParams));
    await requireUser();
    const db = supabaseAdmin();
    const now = Date.now();
    // Keep the tail fresh even between cron ticks (throttled per instance).
    const { future, proxy } = ROOT_FEED[q.root];
    const lookbackMs = Math.max(serverEnv.scanLookbackDays * DAY, now - q.from);
    await Promise.all([
      refreshFeed(db, proxy, now, { lookbackMs, minIntervalMs: 20_000 }),
      refreshFeed(db, future, now, { lookbackMs, minIntervalMs: 50_000 }),
    ]);
    const r = await rootBars(db, q.root, q.from, Math.min(q.to, now + MINUTE), now);
    const bars = q.tf === '1m' ? r.bars : resampleBars(r.bars, q.tf);
    const last = bars.at(-1);
    return NextResponse.json(
      {
        bars,
        synthetic: { ratio: r.synthetic.ratio, samples: r.synthetic.samples, lastRealT: r.synthetic.lastRealT, syntheticFrom: r.synthetic.syntheticFrom, lowConfidence: r.synthetic.lowConfidence },
        quality: last?.quality ?? 'delayed',
      },
      { headers: { 'cache-control': 'no-store' } },
    );
  } catch (e) {
    return errorResponse(e);
  }
}
