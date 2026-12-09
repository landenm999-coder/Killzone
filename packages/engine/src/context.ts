/**
 * Per-root analysis context: every building block computed once over the bars visible at asOf.
 * The setup state machine and the snapshot both read from here.
 */
import {
  MINUTE_MS, TF_MS, atrSeries, tickOf, type Level, type QualifiedBar, type Root, type Timeframe,
} from '@kz/core';
import { biasTrend, type BiasTrend } from './bias';
import type { ResolvedConfig } from './config';
import { detectFvgs, type FvgEx } from './fvg';
import { buildLevels } from './levels';
import { completeOnly, resample } from './resample';
import { detectBreaks, type BreakEx } from './structure';
import { detectSweeps, type SweepEx } from './sweeps';
import { detectSwings, type SwingEx } from './swings';

export interface TfCtx {
  tf: Timeframe;
  tfMs: number;
  bars: QualifiedBar[];
  atr: number[];
  swings: SwingEx[];
  /** Sorted by confirmation index (candle 3). */
  fvgs: FvgEx[];
  /** FVGs that inverted, sorted by inversion index. */
  inversions: FvgEx[];
  breaks: BreakEx[];
  /** Breaks keyed by bar index. */
  breaksAt: Map<number, BreakEx[]>;
  sweeps: SweepEx[];
}

export interface RootCtx {
  root: Root;
  tick: number;
  bars1m: QualifiedBar[];
  levels: Level[];
  tfs: Map<Timeframe, TfCtx>;
  biasTrends: BiasTrend[];
}

/** Resampling chain: each TF is built from the nearest lower TF that nests into it. */
const PARENT: Partial<Record<Timeframe, Timeframe>> = { '5m': '1m', '15m': '5m', '1h': '15m', '4h': '1h', '1d': '1h' };
const ORDER: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];

export function buildRootCtx(root: Root, bars1m: QualifiedBar[], cfg: ResolvedConfig, asOf: number): RootCtx {
  const tick = tickOf(root);
  const need = new Set<Timeframe>(['1m', ...cfg.entryTimeframes, ...cfg.swingLevelTfs, ...cfg.biasTimeframes, ...cfg.snapshotSwingTfs]);
  // Close the chain so every needed TF has its parent built.
  for (const tf of [...need]) for (let p = PARENT[tf]; p; p = PARENT[p]) need.add(p);

  // Raw (incl. the forming bucket) and complete-only series per TF.
  const raw = new Map<Timeframe, QualifiedBar[]>();
  const series = new Map<Timeframe, QualifiedBar[]>();
  for (const tf of ORDER) {
    if (!need.has(tf)) continue;
    const r = tf === '1m' ? bars1m : resample(raw.get(PARENT[tf]!)!, tf);
    raw.set(tf, r);
    series.set(tf, tf === '1m' ? bars1m : completeOnly(r, tf, asOf));
  }

  const tfs = new Map<Timeframe, TfCtx>();
  const ctxFor = (tf: Timeframe): TfCtx => {
    let c = tfs.get(tf);
    if (!c) {
      const bars = series.get(tf)!;
      const atr = atrSeries(bars, cfg.atrLen);
      const swings = detectSwings(bars, root, tf, cfg.swingLen[tf] ?? 2);
      c = { tf, tfMs: TF_MS[tf], bars, atr, swings, fvgs: [], inversions: [], breaks: [], breaksAt: new Map(), sweeps: [] };
      tfs.set(tf, c);
    }
    return c;
  };
  for (const tf of need) ctxFor(tf);

  // Structure breaks on entry and bias timeframes.
  const dispCfg = { dispBodyAtr: cfg.dispBodyAtr, dispBodyRatio: cfg.dispBodyRatio, dispMaxCandles: cfg.dispMaxCandles };
  for (const tf of new Set([...cfg.entryTimeframes, ...cfg.biasTimeframes])) {
    const c = ctxFor(tf);
    c.breaks = detectBreaks(c.bars, c.atr, c.swings, root, tf, dispCfg);
    for (const b of c.breaks) {
      const arr = c.breaksAt.get(b.idx);
      if (arr) arr.push(b);
      else c.breaksAt.set(b.idx, [b]);
    }
  }

  const levels = buildLevels({
    root, tick, bars1m, asOf, cfg,
    swingSources: cfg.swingLevelTfs.map((tf) => ({ tf, swings: ctxFor(tf).swings, bars: ctxFor(tf).bars })),
  });

  for (const tf of cfg.entryTimeframes) {
    const c = ctxFor(tf);
    c.fvgs = detectFvgs(c.bars, c.atr, root, tf, tick, cfg);
    c.inversions = c.fvgs.filter((f) => f.invertIdx !== Infinity).sort((a, b) => a.invertIdx - b.invertIdx);
    c.sweeps = detectSweeps(c.bars, levels, root, tf, tick, cfg.sweepReclaimBars);
  }

  const biasTrends = cfg.biasTimeframes.map((tf) => biasTrend(tf, ctxFor(tf).breaks));
  return { root, tick, bars1m, levels, tfs, biasTrends };
}

/** Bars visible at asOf: closed by asOf (t + 1m ≤ asOf). Sorts/dedupes defensively. */
export function visibleBars(bars: readonly QualifiedBar[] | undefined, asOf: number): QualifiedBar[] {
  if (!bars || bars.length === 0) return [];
  let sorted = true;
  for (let i = 1; i < bars.length; i++) if (bars[i].t <= bars[i - 1].t) { sorted = false; break; }
  let src: readonly QualifiedBar[] = bars;
  if (!sorted) {
    const byT = new Map<number, QualifiedBar>();
    for (const b of bars) byT.set(b.t, b);
    src = [...byT.values()].sort((a, b) => a.t - b.t);
  }
  let lo = 0;
  let hi = src.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (src[mid].t + MINUTE_MS <= asOf) lo = mid + 1;
    else hi = mid;
  }
  return lo === src.length && src === bars ? (bars as QualifiedBar[]) : src.slice(0, lo);
}
