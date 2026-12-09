/**
 * Per-trade math. Identical to the legacy `calc(t)`:
 *   gross = (exit − entry) × qty × mult × dir
 *   pnl   = gross − fees
 *   risk  = |entry − stop| × qty × mult   (no stop or stop 0 → no R)
 *   r     = gross / risk                  (R is on gross, before fees — legacy behaviour)
 *   hold  = exitTime − time in minutes, only when exit ≥ entry on the clock
 */
import type { Trade } from '@kz/core';
import { mins } from './format';

export interface TradeCalc {
  gross: number;
  pnl: number;
  risk: number;
  r: number | null;
  hold: number | null;
  /** Signed price move in points in the trade's favour. */
  pts: number;
}

export type CalcTrade = Trade & TradeCalc;

export function calc(t: Pick<Trade, 'entry' | 'exit' | 'qty' | 'side' | 'stop' | 'fees' | 'mult' | 'time' | 'exitTime'>): TradeCalc {
  const m = +t.mult || 1;
  const dir = t.side === 'Short' ? -1 : 1;
  const pts = (t.exit - t.entry) * dir;
  const gross = pts * t.qty * m;
  const risk = t.stop ? Math.abs(t.entry - t.stop) * t.qty * m : 0;
  const a = mins(t.time);
  const b = mins(t.exitTime);
  return {
    gross,
    pnl: gross - (+(t.fees ?? 0) || 0),
    risk,
    r: risk ? gross / risk : null,
    hold: a != null && b != null && b >= a ? b - a : null,
    pts,
  };
}

/** Chronological sort key (date + time). */
export const chronoKey = (t: Pick<Trade, 'date' | 'time'>) => t.date + (t.time || '');

/** Legacy `all()`: every trade with its calc, oldest first. */
export function withCalc(trades: Trade[]): CalcTrade[] {
  return trades
    .map((t) => ({ ...t, ...calc(t) }))
    .sort((a, b) => chronoKey(a).localeCompare(chronoKey(b)) || (a.createdAt ?? 0) - (b.createdAt ?? 0));
}

/** Result bucket used by filters. */
export function result(t: { pnl: number }): 'win' | 'loss' | 'scratch' {
  return t.pnl > 0 ? 'win' : t.pnl < 0 ? 'loss' : 'scratch';
}
