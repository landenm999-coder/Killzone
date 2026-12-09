/**
 * Period selection and trade-table filtering. Pure: pass `today` (YYYY-MM-DD in the trader's tz).
 */
import type { Trade } from '@kz/core';
import type { CalcTrade } from './calc';
import { engineRoot, symbolRoot } from './instruments';
import { addDays } from './time';

export type PeriodKey = 'all' | 'ytd' | 'mtd' | '30d' | '7d' | 'custom';

export interface Period {
  key: PeriodKey;
  from?: string;
  to?: string;
}

export const PERIODS: { key: PeriodKey; label: string; long: string }[] = [
  { key: 'all', label: 'All', long: 'all time' },
  { key: 'ytd', label: 'YTD', long: 'this year' },
  { key: 'mtd', label: 'MTD', long: 'this month' },
  { key: '30d', label: '30D', long: 'the last 30 days' },
  { key: '7d', label: '7D', long: 'the last 7 days' },
  { key: 'custom', label: 'Custom', long: 'a custom range' },
];

/** Inclusive [from, to] date bounds for a period. Legacy 30D/7D = today − 29 / − 6. */
export function periodRange(p: Period, today: string): { from?: string; to?: string } {
  switch (p.key) {
    case 'all': return {};
    case 'ytd': return { from: today.slice(0, 4) + '-01-01', to: today };
    case 'mtd': return { from: today.slice(0, 7) + '-01', to: today };
    case '30d': return { from: addDays(today, -29), to: today };
    case '7d': return { from: addDays(today, -6), to: today };
    case 'custom': return { from: p.from || undefined, to: p.to || undefined };
  }
}

export function inRange(date: string, r: { from?: string; to?: string }): boolean {
  return (!r.from || date >= r.from) && (!r.to || date <= r.to);
}

export type ResultFilter = '' | 'win' | 'loss' | 'scratch' | 'mistake' | 'clean';

export interface TradeFilter {
  q?: string;
  setup?: string;
  result?: ResultFilter;
  mistake?: string;
  from?: string;
  to?: string;
  account?: string;
  source?: Trade['source'] | '';
  symbol?: string;
  side?: '' | 'Long' | 'Short';
}

export function matchesFilter(t: CalcTrade, f: TradeFilter): boolean {
  if (f.q) {
    const q = f.q.trim().toLowerCase();
    if (q) {
      const hay = [t.symbol, symbolRoot(t.symbol), t.side, t.setupTag, t.notes, (t.mistakes || []).join(' '), t.date].join(' ').toLowerCase();
      // All words must match, in any field.
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
  }
  if (f.setup) {
    if (f.setup === '__none' ? !!t.setupTag : t.setupTag !== f.setup) return false;
  }
  if (f.result) {
    const mis = (t.mistakes || []).length > 0;
    if (f.result === 'win' && !(t.pnl > 0)) return false;
    if (f.result === 'loss' && !(t.pnl < 0)) return false;
    if (f.result === 'scratch' && t.pnl !== 0) return false;
    if (f.result === 'mistake' && !mis) return false;
    if (f.result === 'clean' && mis) return false;
  }
  if (f.mistake && !(t.mistakes || []).includes(f.mistake)) return false;
  if (!inRange(t.date, { from: f.from, to: f.to })) return false;
  if (f.account && (t.accountId || '') !== (f.account === '__none' ? '' : f.account)) return false;
  if (f.source && t.source !== f.source) return false;
  if (f.symbol && symbolRoot(t.symbol) !== f.symbol && engineRoot(t.symbol) !== f.symbol) return false;
  if (f.side && t.side !== f.side) return false;
  return true;
}

export function activeFilterCount(f: TradeFilter): number {
  return (['setup', 'result', 'mistake', 'from', 'to', 'account', 'source', 'symbol', 'side'] as const).filter((k) => !!f[k]).length + (f.q?.trim() ? 1 : 0);
}

export type SortKey = 'date' | 'symbol' | 'side' | 'qty' | 'entry' | 'exit' | 'pnl' | 'r' | 'hold' | 'setupTag' | 'rating' | 'pts';
export interface Sort { k: SortKey; d: 1 | -1 }

/** Legacy default direction: numbers that are "bigger is interesting" sort descending first. */
export function nextSort(cur: Sort, k: SortKey): Sort {
  if (cur.k === k) return { k, d: cur.d === 1 ? -1 : 1 };
  return { k, d: ['date', 'pnl', 'r', 'rating', 'hold', 'pts'].includes(k) ? -1 : 1 };
}

/** Legacy comparator: empty values always last regardless of direction. */
export function sortTrades(ts: CalcTrade[], s: Sort): CalcTrade[] {
  const val = (t: CalcTrade): string | number | null | undefined =>
    s.k === 'date' ? t.date + (t.time || '') : (t[s.k] as string | number | null | undefined);
  return [...ts].sort((a, b) => {
    const av = val(a), bv = val(b);
    const ae = av == null || av === '', be = bv == null || bv === '';
    if (ae && be) return 0;
    if (ae) return 1;
    if (be) return -1;
    return (typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv))) * s.d;
  });
}
