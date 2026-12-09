/**
 * Fair value gaps (ICT): a 3-candle imbalance. Bullish when candle 3's low is above candle 1's
 * high, bearish when candle 3's high is below candle 1's low. The middle candle is the
 * displacement candle. CE (consequent encroachment) is the 50% of the gap.
 *
 * Lifecycle tracked bar by bar after the gap is confirmed (candle 3 closed):
 *  - touchedAt: first trade into the gap (partial mitigation)
 *  - filledAt:  first trade through the far edge (full mitigation)
 *  - invertedAt: first *close* through the far edge. The gap then becomes an IFVG (inversion FVG)
 *    with flipped polarity: a failed bullish gap acts as bearish resistance and vice versa.
 */
import { roundToTick, type Bar, type FVG, type Root, type Timeframe } from '@kz/core';
import { bucketEnd } from './resample';

export interface FvgEx extends FVG {
  size: number;
  /** Index of the middle candle. */
  midIdx: number;
  /** Index of candle 3 (gap confirmed at its close). */
  idx: number;
  /** Bar indices of lifecycle events (Infinity when not happened). */
  touchIdx: number;
  fillIdx: number;
  invertIdx: number;
}

export interface FvgCfg {
  minFvgTicks: number;
  minFvgAtr: number;
  fvgTrackBars: number;
}

export function detectFvgs(
  bars: readonly Bar[],
  atr: readonly number[],
  root: Root,
  tf: Timeframe,
  tick: number,
  cfg: FvgCfg,
): FvgEx[] {
  const out: FvgEx[] = [];
  const n = bars.length;
  for (let i = 2; i < n; i++) {
    const a = bars[i - 2];
    const c = bars[i];
    const minSize = Math.max(cfg.minFvgTicks * tick, cfg.minFvgAtr * atr[i - 1]);
    let dir: 'bull' | 'bear' | null = null;
    let top = 0;
    let bottom = 0;
    if (c.l > a.h && c.l - a.h >= minSize) {
      dir = 'bull';
      top = c.l;
      bottom = a.h;
    } else if (c.h < a.l && a.l - c.h >= minSize) {
      dir = 'bear';
      top = a.l;
      bottom = c.h;
    }
    if (!dir) continue;
    const mid = bars[i - 1];
    const f: FvgEx = {
      id: `${root}:${tf}:FVG:${dir}:${mid.t}`,
      root, tf,
      t: mid.t,
      confirmedAt: bucketEnd(c.t, tf),
      dir, top, bottom,
      ce: roundToTick((top + bottom) / 2, tick / 2),
      size: top - bottom,
      midIdx: i - 1,
      idx: i,
      touchIdx: Infinity,
      fillIdx: Infinity,
      invertIdx: Infinity,
    };
    trackFvg(f, bars, cfg.fvgTrackBars);
    out.push(f);
  }
  return out;
}

function trackFvg(f: FvgEx, bars: readonly Bar[], maxBars: number): void {
  const end = Math.min(bars.length, f.idx + 1 + maxBars);
  for (let j = f.idx + 1; j < end; j++) {
    const b = bars[j];
    if (f.dir === 'bull') {
      if (f.touchIdx === Infinity && b.l <= f.top) { f.touchIdx = j; f.touchedAt = b.t; }
      if (f.fillIdx === Infinity && b.l <= f.bottom) { f.fillIdx = j; f.filledAt = b.t; }
      if (b.c < f.bottom) { f.invertIdx = j; f.invertedAt = b.t; break; }
    } else {
      if (f.touchIdx === Infinity && b.h >= f.bottom) { f.touchIdx = j; f.touchedAt = b.t; }
      if (f.fillIdx === Infinity && b.h >= f.top) { f.fillIdx = j; f.filledAt = b.t; }
      if (b.c > f.top) { f.invertIdx = j; f.invertedAt = b.t; break; }
    }
  }
}

/** Strip internal fields for public output. */
export function publicFvg(f: FvgEx): FVG {
  const o: FVG = { id: f.id, root: f.root, tf: f.tf, t: f.t, confirmedAt: f.confirmedAt, dir: f.dir, top: f.top, bottom: f.bottom, ce: f.ce, size: f.size };
  if (f.touchedAt !== undefined) o.touchedAt = f.touchedAt;
  if (f.filledAt !== undefined) o.filledAt = f.filledAt;
  if (f.invertedAt !== undefined) o.invertedAt = f.invertedAt;
  return o;
}

/** View of an FVG as known at bar index i (lifecycle events after i are hidden: no lookahead). */
export function fvgAsOf(f: FvgEx, i: number): FVG {
  const o = publicFvg(f);
  if (f.touchIdx > i) delete o.touchedAt;
  if (f.fillIdx > i) delete o.filledAt;
  if (f.invertIdx > i) delete o.invertedAt;
  return o;
}
