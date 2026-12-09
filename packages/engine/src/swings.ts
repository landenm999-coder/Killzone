/**
 * Fractal swing pivots (ICT "swing high / swing low"): a bar whose high is above the `len` bars
 * on each side. Non-repainting: a pivot only exists once its right-hand bars have closed, and
 * `confirmedAt` records that moment. Consumers must ignore a swing before its confirmedAt.
 *
 * Ties: strictly above the left bars, at-or-above the right bars, so a flat double top yields
 * exactly one pivot (the first bar).
 */
import type { Bar, Root, Swing, Timeframe } from '@kz/core';
import { bucketEnd } from './resample';

export interface SwingEx extends Swing {
  /** Index of the pivot bar in the source array. */
  idx: number;
}

export function detectSwings(bars: readonly Bar[], root: Root, tf: Timeframe, len: number): SwingEx[] {
  const out: SwingEx[] = [];
  const n = bars.length;
  for (let i = len; i + len < n; i++) {
    const h = bars[i].h;
    const l = bars[i].l;
    let isH = true;
    let isL = true;
    for (let k = 1; k <= len && (isH || isL); k++) {
      const left = bars[i - k];
      const right = bars[i + k];
      if (isH && (left.h >= h || right.h > h)) isH = false;
      if (isL && (left.l <= l || right.l < l)) isL = false;
    }
    if (!isH && !isL) continue;
    const confirmedAt = bucketEnd(bars[i + len].t, tf);
    if (isH) out.push({ root, tf, t: bars[i].t, confirmedAt, price: h, type: 'H', idx: i });
    if (isL) out.push({ root, tf, t: bars[i].t, confirmedAt, price: l, type: 'L', idx: i });
  }
  return out;
}

/** Strip the internal index for public output. */
export function publicSwing(s: SwingEx): Swing {
  return { root: s.root, tf: s.tf, t: s.t, confirmedAt: s.confirmedAt, price: s.price, type: s.type };
}
