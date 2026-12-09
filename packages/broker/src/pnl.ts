import type { Trade, TradeSymbol } from '@kz/core';

/** Net dollar P&L of a journal trade (same math as the legacy journal's `calc`). */
export function tradePnl(t: Pick<Trade, 'side' | 'entry' | 'exit' | 'qty' | 'mult' | 'fees'>): number {
  const dir = t.side === 'Long' ? 1 : -1;
  const gross = (t.exit - t.entry) * dir * t.qty * t.mult;
  return round2(gross - (t.fees ?? 0));
}

export const round2 = (n: number) => Math.round(n * 100) / 100;

const MICRO = /^(MNQ|MES|MYM|M2K|MCL|MGC)/i;

/** Contracts expressed in minis: 10 micros = 1 mini. */
export function miniEquivalent(symbol: string, qty: number): number {
  return MICRO.test(symbol.trim()) ? qty / 10 : qty;
}

/** Best-effort map from a journal/broker symbol string ("MNQZ5", "NQ1!", "CME_MINI:NQ") to a TradeSymbol. */
export function toTradeSymbol(raw: string): TradeSymbol | null {
  const s = raw.toUpperCase().replace(/^.*:/, '');
  if (s.startsWith('MNQ')) return 'MNQ';
  if (s.startsWith('MES')) return 'MES';
  if (s.startsWith('NQ') || s.startsWith('ENQ')) return 'NQ';
  if (s.startsWith('ES') || s.startsWith('EP')) return 'ES';
  return null;
}

export const POINT_VALUE: Record<TradeSymbol, number> = { NQ: 20, MNQ: 2, ES: 50, MES: 5 };
export const TICK_SIZE: Record<TradeSymbol, number> = { NQ: 0.25, MNQ: 0.25, ES: 0.25, MES: 0.25 };
