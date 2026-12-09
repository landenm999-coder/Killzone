/**
 * Server market data: Yahoo → `bars` table, with a warm in-memory cache so a scan only fetches the tail.
 * Futures (NQ=F, ES=F) are stored as `delayed`, proxies (QQQ, SPY) as `realtime`; synthetic bars are derived, never stored.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FeedSymbol, ProxySymbol, QualifiedBar, Root } from '@kz/core';
import { DAY, MINUTE, YahooProvider, isProxyOpen, isFuturesOpen, mergeBars, sliceRange, stitchSynthetic, type SyntheticStatus } from '@kz/data';
import { serverEnv } from './env';

export const ROOT_FEED: Record<Root, { future: FeedSymbol; proxy: ProxySymbol }> = {
  NQ: { future: 'NQ=F', proxy: 'QQQ' },
  ES: { future: 'ES=F', proxy: 'SPY' },
};
export const ALL_FEEDS: FeedSymbol[] = ['NQ=F', 'ES=F', 'QQQ', 'SPY'];
const FUTURES = new Set<FeedSymbol>(['NQ=F', 'ES=F']);
/** Yahoo shows CME futures ~10 minutes late; the bar at now-10m is still forming. */
const FUTURES_DELAY = 10 * MINUTE;
/** Re-fetch this much before the newest stored bar (revisions, forming bars). */
const OVERLAP = 15 * MINUTE;
/** Yahoo 1m history limit. */
const YAHOO_1M_MAX = 29 * DAY;

interface CacheEntry { bars: QualifiedBar[]; from: number; fetchedAt: number }
const cache = new Map<FeedSymbol, CacheEntry>();

const yahoo = new YahooProvider({ timeoutMs: 4000 });

type Row = [number, number, number, number, number, number, QualifiedBar['quality']];

/** Read 1m bars from the DB through the kz_bars RPC (one JSON payload, no PostgREST row cap). */
export async function readStoredBars(db: SupabaseClient, symbol: FeedSymbol, from: number, to: number): Promise<QualifiedBar[]> {
  const { data, error } = await db.rpc('kz_bars', {
    p_symbol: symbol, p_tf: '1m', p_from: new Date(from).toISOString(), p_to: new Date(to).toISOString(),
  });
  if (error) throw new Error(`kz_bars(${symbol}): ${error.message}`);
  return ((data ?? []) as Row[]).map(([t, o, h, l, c, v, quality]) => ({ t: Number(t), o, h, l, c, v: v ?? 0, quality }));
}

export async function upsertBars(db: SupabaseClient, symbol: FeedSymbol, bars: QualifiedBar[]): Promise<void> {
  const rows = bars.map((b) => ({ symbol, tf: '1m', t: new Date(b.t).toISOString(), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, quality: b.quality }));
  const chunks: typeof rows[] = [];
  for (let i = 0; i < rows.length; i += 1000) chunks.push(rows.slice(i, i + 1000));
  // Limited parallelism keeps cold-start backfills inside the 10 s budget without hammering PostgREST.
  for (let i = 0; i < chunks.length; i += 4) {
    const res = await Promise.all(chunks.slice(i, i + 4).map((c) => db.from('bars').upsert(c, { onConflict: 'symbol,tf,t' })));
    const err = res.find((r) => r.error)?.error;
    if (err) throw new Error(`upsert bars ${symbol}: ${err.message}`);
  }
}

/** Load the cache for a symbol from the DB if it isn't warm. */
async function warm(db: SupabaseClient, symbol: FeedSymbol, from: number, now: number): Promise<CacheEntry> {
  const c = cache.get(symbol);
  if (c && c.from <= from) return c;
  const bars = await readStoredBars(db, symbol, from, now + MINUTE);
  const entry: CacheEntry = { bars: c ? mergeBars(bars, c.bars) : bars, from, fetchedAt: c?.fetchedAt ?? 0 };
  cache.set(symbol, entry);
  return entry;
}

export interface FeedRefresh { symbol: FeedSymbol; fetched: number; lastT: number | null; ms: number; error?: string; skipped?: boolean }

/**
 * Fetch the Yahoo tail for a symbol (or a backfill when nothing is stored), upsert, merge into cache.
 * minIntervalMs throttles repeated refreshes from /api/bars.
 */
export async function refreshFeed(db: SupabaseClient, symbol: FeedSymbol, now: number, opts: { lookbackMs: number; minIntervalMs?: number }): Promise<FeedRefresh> {
  const started = Date.now();
  const from = now - opts.lookbackMs;
  const entry = await warm(db, symbol, from, now);
  if (opts.minIntervalMs && now - entry.fetchedAt < opts.minIntervalMs) {
    return { symbol, fetched: 0, lastT: entry.bars.at(-1)?.t ?? null, ms: Date.now() - started, skipped: true };
  }
  const isFut = FUTURES.has(symbol);
  const open = isFut ? isFuturesOpen(now) || isFuturesOpen(now - FUTURES_DELAY) : isProxyOpen(now) || isProxyOpen(now - 5 * MINUTE);
  const last = entry.bars.at(-1)?.t;
  // Market closed and we already have data up to the close: nothing to fetch.
  if (!open && last != null && now - last < 3 * DAY && entry.fetchedAt > 0) {
    return { symbol, fetched: 0, lastT: last, ms: Date.now() - started, skipped: true };
  }
  const fetchFrom = Math.max(now - YAHOO_1M_MAX, last != null ? last - OVERLAP : from);
  try {
    const dropAfter = isFut ? now - FUTURES_DELAY : now;
    let bars = await yahoo.getBars(symbol, '1m', fetchFrom, now + MINUTE);
    // Drop the forming bar (futures: the one ~10 min back) so the engine only sees closed minutes.
    bars = bars.filter((b) => b.t + MINUTE <= dropAfter);
    if (bars.length) await upsertBars(db, symbol, bars);
    entry.bars = mergeBars(entry.bars.filter((b) => b.t >= from), bars);
    entry.fetchedAt = now;
    return { symbol, fetched: bars.length, lastT: entry.bars.at(-1)?.t ?? null, ms: Date.now() - started };
  } catch (e) {
    return { symbol, fetched: 0, lastT: last ?? null, ms: Date.now() - started, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function refreshAll(db: SupabaseClient, now: number, opts: { lookbackMs: number; minIntervalMs?: number }): Promise<FeedRefresh[]> {
  return Promise.all(ALL_FEEDS.map((s) => refreshFeed(db, s, now, opts)));
}

export interface RootBars { bars: QualifiedBar[]; synthetic: SyntheticStatus }

/** Delayed futures + synthetic tail for a root, from cache (call refresh first). */
export async function rootBars(db: SupabaseClient, root: Root, from: number, to: number, now: number): Promise<RootBars> {
  const { future, proxy } = ROOT_FEED[root];
  const lookFrom = Math.min(from, now - serverEnv.scanLookbackDays * DAY);
  const [f, p] = await Promise.all([warm(db, future, lookFrom, now), warm(db, proxy, lookFrom, now)]);
  // Ratio needs overlap: use the full cached window, then cut to [from, to).
  const proxyTail = p.bars.filter((b) => b.t + MINUTE <= now);
  const s = stitchSynthetic(f.bars, proxyTail, { tick: 0.25 });
  return { bars: sliceRange(s.bars, from, to), synthetic: s.status };
}

/** Newest stored bar per feed, for /api/health. */
export async function feedStatus(db: SupabaseClient, now: number): Promise<Record<FeedSymbol, { lastBarT: number | null; lagMin: number | null; quality: string }>> {
  const out = {} as Record<FeedSymbol, { lastBarT: number | null; lagMin: number | null; quality: string }>;
  await Promise.all(ALL_FEEDS.map(async (s) => {
    const { data } = await db.from('bars').select('t,quality').eq('symbol', s).eq('tf', '1m').order('t', { ascending: false }).limit(1).maybeSingle();
    const t = data ? Date.parse(data.t as string) : null;
    out[s] = { lastBarT: t, lagMin: t == null ? null : Math.round((now - t) / MINUTE), quality: (data?.quality as string) ?? (FUTURES.has(s) ? 'delayed' : 'realtime') };
  }));
  return out;
}

/** Test hook. */
export function _clearMarketCache(): void {
  cache.clear();
}
