/**
 * SMT divergence (ICT "Smart Money Technique"): correlated indices should take the same
 * liquidity together. When NQ runs a high but ES fails to (or vice versa) inside the same window,
 * the move lacks agreement: a bearish SMT at a buy-side sweep, a bullish SMT at a sell-side sweep.
 *
 * Compared level-to-level: the other root's matching level (same kind, same formation time for
 * session/day levels; nearest formation within `matchWindowMin` for swing / equal levels).
 * Evaluated with data up to the sweep's reclaim bar close only (no lookahead).
 */
import { MINUTE_MS, formatEtTime, type Bar, type Level, type Root, type SmtDivergence } from '@kz/core';
import type { SweepEx } from './sweeps';

export interface SmtSide {
  root: Root;
  bars1m: readonly Bar[];
  levels: readonly Level[];
  tick: number;
}

/** Formation-time tolerance when matching swing/equal levels across roots. */
const FLOATING_KINDS = new Set(['EQH', 'EQL', 'SWING_H', 'SWING_L']);

function counterpart(level: Level, other: readonly Level[], matchWindowMs: number): Level | null {
  if (!FLOATING_KINDS.has(level.kind)) {
    return other.find((l) => l.kind === level.kind && l.formedAt === level.formedAt) ?? null;
  }
  let best: Level | null = null;
  for (const l of other) {
    if (l.kind !== level.kind) continue;
    const d = Math.abs(l.formedAt - level.formedAt);
    if (d <= matchWindowMs && (!best || d < Math.abs(best.formedAt - level.formedAt))) best = l;
  }
  return best;
}

export function smtForSweep(
  sweep: SweepEx,
  reclaimClose: number,
  other: SmtSide,
  windowBars: number,
): SmtDivergence | null {
  const windowMs = windowBars * MINUTE_MS;
  const cp = counterpart(sweep.level, other.levels, windowMs * 3);
  if (!cp) return null;
  const windowStart = sweep.t - windowMs;
  // The other root took its level well before this window: no simultaneous comparison possible.
  if (cp.sweptAt !== undefined && cp.sweptAt < windowStart) return null;
  const buy = sweep.side === 'buy';
  let ext = buy ? -Infinity : Infinity;
  let count = 0;
  // Bars are ascending; binary search the window start.
  const bars = other.bars1m;
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].t < windowStart) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < bars.length && bars[i].t + MINUTE_MS <= reclaimClose; i++) {
    count++;
    if (buy ? bars[i].h > ext : bars[i].l < ext) ext = buy ? bars[i].h : bars[i].l;
  }
  if (count === 0) return null;
  const failed = buy ? ext < cp.price + other.tick : ext > cp.price - other.tick;
  if (!failed) return null;
  const what = sweep.level.label ?? sweep.level.kind;
  return {
    t: sweep.reclaimedAt,
    dir: buy ? 'bear' : 'bull',
    leader: sweep.root,
    laggard: other.root,
    note: `${sweep.root} took ${what} at ${formatEtTime(sweep.t)}; ${other.root} failed to (${buy ? 'high' : 'low'} ${ext} vs ${cp.price})`,
  };
}
