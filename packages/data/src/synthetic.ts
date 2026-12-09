/**
 * Synthetic futures from free real-time proxies (SPEC §2):
 *   NQ ≈ QQQ × r, ES ≈ SPY × r, r = median(future close / proxy close) over the last N aligned minutes.
 * Synthetic bars are produced only for minutes after the last real (delayed) futures bar.
 */
import type { Bar, QualifiedBar } from '@kz/core';
import { alignBars, roundToTick } from './bars';
import { DAY, MINUTE } from './time';

export interface RatioResult {
  ratio: number;
  /** Number of aligned minutes the median was taken over. */
  samples: number;
  /** t of the newest aligned minute used. */
  at: number;
}

export function median(xs: number[]): number {
  if (!xs.length) return NaN;
  const s = xs.slice().sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/**
 * Rolling-median ratio future/proxy over the last `window` minutes present in both series (closes),
 * considering only bars with t <= asOf.
 */
export function computeRatio(futures: Bar[], proxy: Bar[], opts: { window?: number; asOf?: number } = {}): RatioResult | null {
  const window = opts.window ?? 30;
  const asOf = opts.asOf ?? Infinity;
  const pairs = alignBars(futures, proxy).filter(([f, p]) => f.t <= asOf && p.c > 0 && f.c > 0);
  if (!pairs.length) return null;
  const last = pairs.slice(-window);
  return { ratio: median(last.map(([f, p]) => f.c / p.c)), samples: last.length, at: last[last.length - 1][0].t };
}

export interface SyntheticOptions {
  window?: number;
  /** Futures tick size for rounding (NQ/ES 0.25). */
  tick?: number;
  /** Fewer aligned samples than this marks the result low-confidence. Default 10. */
  minSamples?: number;
  /** Ratio older than this (vs the first synthetic minute) is stale. Default 3 days (covers weekends). */
  maxRatioAgeMs?: number;
}

export interface SyntheticStatus {
  ratio: number | null;
  samples: number;
  ratioAt: number | null;
  /** Last real futures minute. */
  lastRealT: number | null;
  /** First synthetic minute, if any. */
  syntheticFrom: number | null;
  syntheticCount: number;
  /** Low confidence: too few samples or stale ratio. Still usable, but the UI should say so. */
  lowConfidence: boolean;
}

export interface SyntheticResult {
  /** Synthetic bars only (quality 'synthetic'). */
  bars: QualifiedBar[];
  status: SyntheticStatus;
}

export function toSyntheticBar(p: Bar, ratio: number, tick: number): QualifiedBar {
  const o = roundToTick(p.o * ratio, tick);
  const h = roundToTick(p.h * ratio, tick);
  const l = roundToTick(p.l * ratio, tick);
  const c = roundToTick(p.c * ratio, tick);
  return { t: p.t, o, h: Math.max(h, o, c), l: Math.min(l, o, c), c, v: p.v, quality: 'synthetic' };
}

/** Build synthetic bars for proxy minutes after the last real futures bar. */
export function buildSynthetic(futures: Bar[], proxy: Bar[], opts: SyntheticOptions = {}): SyntheticResult {
  const tick = opts.tick ?? 0.25;
  const minSamples = opts.minSamples ?? 10;
  const maxAge = opts.maxRatioAgeMs ?? 3 * DAY;
  const lastRealT = futures.length ? futures[futures.length - 1].t : null;
  const r = computeRatio(futures, proxy, { window: opts.window });
  const tail = proxy.filter((b) => lastRealT == null || b.t > lastRealT);
  const empty: SyntheticStatus = {
    ratio: r?.ratio ?? null,
    samples: r?.samples ?? 0,
    ratioAt: r?.at ?? null,
    lastRealT,
    syntheticFrom: null,
    syntheticCount: 0,
    lowConfidence: !r || r.samples < minSamples,
  };
  if (!r || !Number.isFinite(r.ratio) || !tail.length) return { bars: [], status: empty };
  const bars = tail.map((p) => toSyntheticBar(p, r.ratio, tick));
  const age = bars[0].t - r.at;
  return {
    bars,
    status: { ...empty, syntheticFrom: bars[0].t, syntheticCount: bars.length, lowConfidence: r.samples < minSamples || age > maxAge },
  };
}

/** Real futures bars followed by the synthetic tail. */
export function stitchSynthetic(futures: QualifiedBar[], proxy: Bar[], opts: SyntheticOptions = {}): { bars: QualifiedBar[]; status: SyntheticStatus } {
  const syn = buildSynthetic(futures, proxy, opts);
  return { bars: [...futures, ...syn.bars], status: syn.status };
}

/** Convert a single proxy price (e.g. a live tick) to the futures scale. */
export function syntheticPrice(proxyPrice: number, ratio: number, tick = 0.25): number {
  return roundToTick(proxyPrice * ratio, tick);
}

/** Minutes of lag between the newest real futures bar and `now`. */
export function futuresLagMinutes(lastRealT: number | null, now: number): number | null {
  return lastRealT == null ? null : Math.max(0, Math.round((now - lastRealT - MINUTE) / MINUTE));
}
