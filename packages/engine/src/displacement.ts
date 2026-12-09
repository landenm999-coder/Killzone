/**
 * Displacement (ICT): an aggressive, one-sided move that shows institutional intent. Encoded as
 * a single candle, or a run of up to `dispMaxCandles` same-direction candles, whose combined body
 * is ≥ dispBodyAtr × ATR and whose body fills ≥ dispBodyRatio of its range (little wick = conviction).
 * ATR is taken from the bar *before* the run so the move does not inflate its own yardstick.
 */
import type { Bar, Dir } from '@kz/core';

export interface DisplacementCfg {
  dispBodyAtr: number;
  dispBodyRatio: number;
  dispMaxCandles: number;
}

export interface Displacement {
  dir: Dir;
  /** Index of the first candle of the run. */
  from: number;
  /** Index of the last candle (the one evaluated). */
  to: number;
  /** Combined body in points. */
  body: number;
  /** body / ATR. */
  strength: number;
}

/** Displacement ending at bar i in direction dir, or null. Shortest qualifying run wins. */
export function displacementAt(
  bars: readonly Bar[],
  atr: readonly number[],
  i: number,
  dir: Dir,
  cfg: DisplacementCfg,
): Displacement | null {
  let hi = -Infinity;
  let lo = Infinity;
  for (let n = 1; n <= cfg.dispMaxCandles; n++) {
    const j = i - n + 1;
    if (j < 0) break;
    const b = bars[j];
    const directional = dir === 'bull' ? b.c > b.o : b.c < b.o;
    if (!directional) break;
    if (b.h > hi) hi = b.h;
    if (b.l < lo) lo = b.l;
    const body = dir === 'bull' ? bars[i].c - b.o : b.o - bars[i].c;
    const range = hi - lo;
    const ref = atr[j > 0 ? j - 1 : 0];
    if (!(ref > 0) || range <= 0) continue;
    if (body >= cfg.dispBodyAtr * ref && body / range >= cfg.dispBodyRatio) {
      return { dir, from: j, to: i, body, strength: body / ref };
    }
  }
  return null;
}

/** Body of bar i measured in ATRs (used as strength for non-displacement breaks). */
export function bodyStrength(bars: readonly Bar[], atr: readonly number[], i: number): number {
  const ref = atr[i > 0 ? i - 1 : 0];
  return ref > 0 ? Math.abs(bars[i].c - bars[i].o) / ref : 0;
}
