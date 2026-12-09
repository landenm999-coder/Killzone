/**
 * Higher-timeframe bias (TJR: "trade in the direction of the draw"). Three votes:
 *  1. 1h structure: direction of the last 1h break (BOS/MSS).
 *  2. 4h structure: direction of the last 4h break.
 *  3. Draw on liquidity: the nearer untaken PDH/PWH (above) vs PDL/PWL (below).
 * Sum > 0 → bull, < 0 → bear, else neutral. Only breaks whose bar has closed by t count.
 */
import type { Bias, Dir, Level, Timeframe } from '@kz/core';
import { levelActive, levelTakenBy } from './levels';
import { bucketEnd } from './resample';
import type { BreakEx } from './structure';

export interface BiasTrend {
  tf: Timeframe;
  /** Break close times (ascending) and their direction. */
  closes: number[];
  dirs: Dir[];
}

export function biasTrend(tf: Timeframe, breaks: readonly BreakEx[]): BiasTrend {
  const items = breaks.map((b) => ({ c: bucketEnd(b.t, tf), d: b.dir })).sort((a, b) => a.c - b.c);
  return { tf, closes: items.map((x) => x.c), dirs: items.map((x) => x.d) };
}

function trendAt(tr: BiasTrend, t: number): number {
  let lo = 0;
  let hi = tr.closes.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (tr.closes[mid] <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (ans < 0) return 0;
  return tr.dirs[ans] === 'bull' ? 1 : -1;
}

const DRAW_KINDS = new Set(['PDH', 'PDL', 'PWH', 'PWL']);

/** Draw on liquidity: +1 if the nearest untaken day/week level is above price, −1 if below. */
export function drawOnLiquidity(levels: readonly Level[], t: number, price: number): number {
  let up = Infinity;
  let down = Infinity;
  for (const l of levels) {
    if (!DRAW_KINDS.has(l.kind) || !levelActive(l, t) || levelTakenBy(l, t)) continue;
    if (l.side === 'buy' && l.price > price) up = Math.min(up, l.price - price);
    if (l.side === 'sell' && l.price < price) down = Math.min(down, price - l.price);
  }
  if (up === Infinity && down === Infinity) return 0;
  return up <= down ? 1 : -1;
}

export function biasAt(trends: readonly BiasTrend[], levels: readonly Level[], t: number, price: number): Bias {
  let s = 0;
  for (const tr of trends) s += trendAt(tr, t);
  s += drawOnLiquidity(levels, t, price);
  return s > 0 ? 'bull' : s < 0 ? 'bear' : 'neutral';
}
