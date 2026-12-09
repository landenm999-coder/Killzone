/** Bar utilities: sort/dedupe, quality-aware merge, stitch, align, resample. Pure. */
import type { Bar, DataQuality, QualifiedBar, Timeframe } from '@kz/core';
import { TF_MS, floorTo, tradingDayStart, HOUR } from './time';

/** Higher = more trustworthy for the same minute. */
export const QUALITY_RANK: Record<DataQuality, number> = { realtime: 4, delayed: 3, replay: 2, synthetic: 1 };

/** The least trustworthy quality of a set (used when aggregating). */
export function worstQuality(qs: Iterable<DataQuality>): DataQuality {
  let worst: DataQuality | null = null;
  for (const q of qs) if (worst === null || QUALITY_RANK[q] < QUALITY_RANK[worst]) worst = q;
  return worst ?? 'replay';
}

export function isValidBar(b: Partial<Bar> | null | undefined): b is Bar {
  if (!b) return false;
  const { t, o, h, l, c } = b;
  return [t, o, h, l, c].every((x) => typeof x === 'number' && Number.isFinite(x)) && (h as number) >= (l as number);
}

/** Sort ascending by t and keep the last occurrence of each t. */
export function sortDedupe<T extends Bar>(bars: T[]): T[] {
  const m = new Map<number, T>();
  for (const b of bars) m.set(b.t, b);
  return [...m.values()].sort((a, b) => a.t - b.t);
}

/**
 * Merge several bar lists. For the same t the bar with the higher quality rank wins;
 * on a tie the later list wins (so pass fresher data last).
 */
export function mergeBars(...lists: QualifiedBar[][]): QualifiedBar[] {
  const m = new Map<number, QualifiedBar>();
  for (const list of lists) {
    for (const b of list) {
      const prev = m.get(b.t);
      if (!prev || QUALITY_RANK[b.quality] >= QUALITY_RANK[prev.quality]) m.set(b.t, b);
    }
  }
  return [...m.values()].sort((a, b) => a.t - b.t);
}

/** primary bars, followed by tail bars strictly after primary's last t. */
export function stitch(primary: QualifiedBar[], tail: QualifiedBar[]): QualifiedBar[] {
  const last = primary.length ? primary[primary.length - 1].t : -Infinity;
  return [...primary, ...tail.filter((b) => b.t > last)];
}

/** Pairs of bars sharing the same t (both lists sorted ascending). */
export function alignBars<A extends Bar, B extends Bar>(a: A[], b: B[]): Array<[A, B]> {
  const out: Array<[A, B]> = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i].t === b[j].t) out.push([a[i++], b[j++]]);
    else if (a[i].t < b[j].t) i++;
    else j++;
  }
  return out;
}

/** Bars with from <= t < to. Assumes sorted input; uses binary search. */
export function sliceRange<T extends Bar>(bars: T[], from: number, to: number): T[] {
  const lo = lowerBound(bars, from);
  const hi = lowerBound(bars, to);
  return bars.slice(lo, hi);
}

/** First index with bars[i].t >= t. */
export function lowerBound(bars: Bar[], t: number): number {
  let lo = 0, hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Bucket start for a timeframe. 1d and 4h are anchored to the 18:00 ET futures session open. */
export function bucketStart(t: number, tf: Timeframe): number {
  if (tf === '1d') return tradingDayStart(t);
  if (tf === '4h') {
    const start = tradingDayStart(t);
    return start + floorTo(t - start, 4 * HOUR);
  }
  return floorTo(t, TF_MS[tf]);
}

/** Aggregate 1m (or any finer) bars into tf. Quality = worst quality in the bucket. */
export function resampleBars(bars: QualifiedBar[], tf: Timeframe): QualifiedBar[] {
  if (tf === '1m') return bars.slice();
  const out: QualifiedBar[] = [];
  let cur: QualifiedBar | null = null;
  for (const b of bars) {
    const k = bucketStart(b.t, tf);
    if (!cur || cur.t !== k) {
      if (cur) out.push(cur);
      cur = { t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, quality: b.quality };
    } else {
      cur.h = Math.max(cur.h, b.h);
      cur.l = Math.min(cur.l, b.l);
      cur.c = b.c;
      cur.v += b.v;
      cur.quality = worstQuality([cur.quality, b.quality]);
    }
  }
  if (cur) out.push(cur);
  return out;
}

export function withQuality(bars: Bar[], quality: DataQuality): QualifiedBar[] {
  return bars.map((b) => ({ t: b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, quality }));
}

export function roundToTick(price: number, tick: number): number {
  if (!tick) return price;
  const r = Math.round(price / tick) * tick;
  // Kill float noise (e.g. 21450.250000000004).
  const decimals = Math.max(0, Math.ceil(-Math.log10(tick)) + 1);
  return +r.toFixed(decimals);
}
