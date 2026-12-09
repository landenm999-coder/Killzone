/**
 * Liquidity sweeps (TJR "liquidity grab" / ICT "stop run"): a wick trades ≥ 1 tick through a
 * resting level and price closes back on the original side, on the same bar or within
 * `sweepReclaimBars` following bars. A trade-through that keeps closing beyond is a breakout,
 * not a sweep; either way the level's liquidity is consumed and it cannot be swept again.
 *
 * The sweep is only *known* at the reclaim bar's close, so downstream logic acts from reclaimIdx.
 */
import type { Bar, Level, Root, Sweep, Timeframe } from '@kz/core';

export interface SweepEx extends Sweep {
  /** Index of the bar that traded through the level. */
  idx: number;
  /** Index of the bar whose close reclaimed the level. */
  reclaimIdx: number;
}

export function detectSweeps(
  bars: readonly Bar[],
  levels: readonly Level[],
  root: Root,
  tf: Timeframe,
  tick: number,
  reclaimBars: number,
): SweepEx[] {
  const out: SweepEx[] = [];
  const pending = levels.filter((l) => l.side !== 'none').sort((a, b) => a.formedAt - b.formedAt);
  let p = 0;
  let active: Level[] = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    while (p < pending.length && pending[p].formedAt <= b.t) active.push(pending[p++]);
    if (active.length === 0) continue;
    const keep: Level[] = [];
    for (const lv of active) {
      if ((lv.validUntil ?? Infinity) <= b.t) continue;
      const buy = lv.side === 'buy';
      const through = buy ? b.h >= lv.price + tick : b.l <= lv.price - tick;
      if (!through) {
        keep.push(lv);
        continue;
      }
      // Consumed. Did price close back on the original side in time?
      let extreme = buy ? b.h : b.l;
      const last = Math.min(bars.length - 1, i + reclaimBars);
      for (let j = i; j <= last; j++) {
        const bj = bars[j];
        if (buy ? bj.h > extreme : bj.l < extreme) extreme = buy ? bj.h : bj.l;
        if (buy ? bj.c < lv.price : bj.c > lv.price) {
          out.push({
            id: `${root}:${tf}:SWEEP:${lv.id}:${b.t}`,
            root, tf,
            t: b.t,
            level: lv,
            side: buy ? 'buy' : 'sell',
            extreme,
            reclaimedAt: bj.t,
            idx: i,
            reclaimIdx: j,
          });
          break;
        }
      }
    }
    active = keep;
  }
  out.sort((a, b) => a.reclaimIdx - b.reclaimIdx || a.idx - b.idx || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}

export function publicSweep(s: SweepEx): Sweep {
  return { id: s.id, root: s.root, tf: s.tf, t: s.t, level: s.level, side: s.side, extreme: s.extreme, reclaimedAt: s.reclaimedAt };
}
