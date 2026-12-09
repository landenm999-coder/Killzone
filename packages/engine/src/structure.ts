/**
 * Market structure breaks. A break is a candle *close* beyond the most recent confirmed swing
 * on the opposing side (wicks don't count: TJR "body close" rule).
 *  - Close above the latest swing high → bullish break; below the latest swing low → bearish.
 *  - Labelled MSS (market structure shift / CHoCH) when it reverses the prevailing break
 *    direction, BOS (break of structure) when it continues it. The setup state machine treats
 *    the first opposite break after a sweep as the MSS regardless of this generic label.
 * Each swing can be broken once. Swings are only usable after their confirmedAt (no repainting).
 */
import type { Bar, Dir, Root, StructureBreak, Timeframe } from '@kz/core';
import { bodyStrength, displacementAt, type DisplacementCfg } from './displacement';
import type { SwingEx } from './swings';

export interface BreakEx extends StructureBreak {
  idx: number;
  /** First candle index of the displacement run (= idx when no displacement). */
  legFrom: number;
}

export function detectBreaks(
  bars: readonly Bar[],
  atr: readonly number[],
  swings: readonly SwingEx[],
  root: Root,
  tf: Timeframe,
  cfg: DisplacementCfg,
): BreakEx[] {
  const out: BreakEx[] = [];
  // swings are in pivot order; confirmation order is the same for a fixed len.
  let p = 0;
  let lastH: SwingEx | null = null;
  let lastL: SwingEx | null = null;
  let trend: Dir | null = null;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    while (p < swings.length && swings[p].confirmedAt <= b.t) {
      const s = swings[p++];
      if (s.type === 'H') lastH = s;
      else lastL = s;
    }
    const emit = (dir: Dir, s: SwingEx) => {
      const disp = displacementAt(bars, atr, i, dir, cfg);
      out.push({
        id: `${root}:${tf}:BRK:${dir}:${b.t}`,
        root, tf,
        t: b.t,
        dir,
        kind: trend !== null && trend !== dir ? 'MSS' : 'BOS',
        level: s.price,
        swingT: s.t,
        displacement: disp !== null,
        strength: disp ? disp.strength : bodyStrength(bars, atr, i),
        idx: i,
        legFrom: disp ? disp.from : i,
      });
      trend = dir;
    };
    if (lastH && b.c > lastH.price) {
      emit('bull', lastH);
      lastH = null;
    }
    if (lastL && b.c < lastL.price) {
      emit('bear', lastL);
      lastL = null;
    }
  }
  return out;
}

export function publicBreak(b: BreakEx): StructureBreak {
  return { id: b.id, root: b.root, tf: b.tf, t: b.t, dir: b.dir, kind: b.kind, level: b.level, swingT: b.swingT, displacement: b.displacement, strength: b.strength };
}
