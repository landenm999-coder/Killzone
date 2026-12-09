/**
 * Resample 1m bars into higher timeframes.
 *  - 5m / 15m / 1h: clock-aligned buckets. ET offsets are whole hours, so UTC alignment = ET alignment.
 *  - 4h: anchored to the 18:00 ET trading-day open (18, 22, 02, 06, 10, 14 ET); the last bucket is cut at 17:00.
 *  - 1d: one bar per CME trading date (18:00 → 17:00 ET), stamped at the 18:00 open.
 */
import { TF_MS, tradingDayOf, type Bar, type DataQuality, type Timeframe } from '@kz/core';

/** Bucket open time for an instant. */
export function bucketStart(t: number, tf: Timeframe): number {
  if (tf === '1d') return tradingDayOf(t).start;
  if (tf === '4h') {
    const { start } = tradingDayOf(t);
    return start + Math.floor((t - start) / TF_MS['4h']) * TF_MS['4h'];
  }
  const ms = TF_MS[tf];
  return Math.floor(t / ms) * ms;
}

/** Bucket close time (exclusive) for a bucket that opens at `start`. */
export function bucketEnd(start: number, tf: Timeframe): number {
  if (tf === '1d' || tf === '4h') {
    const day = tradingDayOf(start);
    return Math.min(start + TF_MS[tf], day.end);
  }
  return start + TF_MS[tf];
}

/** Worst quality wins when bars of mixed quality are merged: honest labelling. */
const QUALITY_RANK: Record<DataQuality, number> = { realtime: 0, replay: 1, delayed: 2, synthetic: 3 };

export function worstQuality(a: DataQuality, b: DataQuality): DataQuality {
  return QUALITY_RANK[a] >= QUALITY_RANK[b] ? a : b;
}

/**
 * Aggregate ascending bars into `tf` buckets. Preserves a `quality` field if present (worst wins).
 * Includes the last, possibly still-forming bucket; use completeOnly() to drop it.
 */
export function resample<T extends Bar>(bars: readonly T[], tf: Timeframe): T[] {
  if (tf === '1m') return bars.slice();
  const out: T[] = [];
  let cur: (Bar & { quality?: DataQuality }) | null = null;
  let curStart = NaN;
  // bucketStart for sub-hour TFs is pure arithmetic; 4h/1d hit the (cached) trading-day lookup.
  for (const b of bars) {
    const s = bucketStart(b.t, tf);
    if (cur && s === curStart) {
      if (b.h > cur.h) cur.h = b.h;
      if (b.l < cur.l) cur.l = b.l;
      cur.c = b.c;
      cur.v += b.v;
      const q = (b as { quality?: DataQuality }).quality;
      if (q && cur.quality) cur.quality = worstQuality(cur.quality, q);
    } else {
      if (cur) out.push(cur as T);
      curStart = s;
      cur = { t: s, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v };
      const q = (b as { quality?: DataQuality }).quality;
      if (q) cur.quality = q;
    }
  }
  if (cur) out.push(cur as T);
  return out;
}

/** Drop trailing buckets that have not closed by asOf (prevents higher-TF repainting). */
export function completeOnly<T extends Bar>(bars: T[], tf: Timeframe, asOf: number): T[] {
  let n = bars.length;
  while (n > 0 && bucketEnd(bars[n - 1].t, tf) > asOf) n--;
  return n === bars.length ? bars : bars.slice(0, n);
}
