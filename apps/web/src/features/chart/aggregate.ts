import type { QualifiedBar, Timeframe } from '@kz/core';
import { TF_MS } from './time';

/** Bucket start for t at timeframe (hour buckets align in ET too: offsets are whole hours). */
export const bucketOf = (t: number, tf: Timeframe) => Math.floor(t / TF_MS[tf]) * TF_MS[tf];

/** First index with bars[i].t >= t. */
export function lowerBound(bars: readonly { t: number }[], t: number): number {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (bars[m].t < t) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** Aggregate 1m bars from index `from` to the end into tf buckets. */
export function aggregate(bars: readonly QualifiedBar[], tf: Timeframe, from = 0): QualifiedBar[] {
  if (tf === '1m') return bars.slice(from);
  const out: QualifiedBar[] = [];
  let cur: QualifiedBar | null = null;
  for (let i = from; i < bars.length; i++) {
    const b = bars[i];
    const k = bucketOf(b.t, tf);
    if (!cur || cur.t !== k) {
      if (cur) out.push(cur);
      cur = { t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, quality: b.quality };
    } else {
      if (b.h > cur.h) cur.h = b.h;
      if (b.l < cur.l) cur.l = b.l;
      cur.c = b.c;
      cur.v += b.v;
      cur.quality = b.quality;
    }
  }
  if (cur) out.push(cur);
  return out;
}
