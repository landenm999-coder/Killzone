/**
 * Breakdowns. `group` generalises the legacy `grp(key, el, order, fmt)`: a key may return
 * one value, several (mistakes), or null to skip the trade. Rows sort by P&L descending unless
 * an explicit order is given.
 */
import type { CalcTrade } from './calc';
import { mins } from './format';
import { symbolRoot } from './instruments';
import { DOW, DOW_ORDER, dowOf, hourLabel } from './time';

export interface GroupRow {
  key: string;
  label: string;
  n: number;
  w: number;
  l: number;
  pnl: number;
  /** w / (w + l) */
  wr: number;
  /** pnl / n */
  avg: number;
  pf: number;
  avgR: number | null;
  /** Share of total |pnl| across rows, for bar widths (0..1 relative to the largest row). */
  weight: number;
}

export type KeyFn = (t: CalcTrade) => string | string[] | null | undefined;

export function group(ts: CalcTrade[], key: KeyFn, opts: { order?: string[]; label?: (k: string) => string } = {}): GroupRow[] {
  const m = new Map<string, { n: number; w: number; l: number; p: number; sw: number; sl: number; rs: number[] }>();
  for (const t of ts) {
    const ks = key(t);
    for (const k of Array.isArray(ks) ? ks : [ks]) {
      if (k == null || k === '') continue;
      const o = m.get(k) ?? { n: 0, w: 0, l: 0, p: 0, sw: 0, sl: 0, rs: [] };
      o.n++;
      o.p += t.pnl;
      if (t.pnl > 0) { o.w++; o.sw += t.pnl; }
      else if (t.pnl < 0) { o.l++; o.sl += t.pnl; }
      if (t.r != null) o.rs.push(t.r);
      m.set(k, o);
    }
  }
  let keys = [...m.keys()];
  if (opts.order) keys = opts.order.filter((k) => m.has(k)).concat(keys.filter((k) => !opts.order!.includes(k)));
  else keys.sort((a, b) => m.get(b)!.p - m.get(a)!.p);
  const mx = Math.max(1, ...keys.map((k) => Math.abs(m.get(k)!.p)));
  return keys.map((k) => {
    const o = m.get(k)!;
    return {
      key: k,
      label: opts.label ? opts.label(k) : k,
      n: o.n,
      w: o.w,
      l: o.l,
      pnl: o.p,
      wr: o.w + o.l ? o.w / (o.w + o.l) : 0,
      avg: o.p / o.n,
      pf: o.sl ? o.sw / -o.sl : o.sw ? Infinity : 0,
      avgR: o.rs.length ? o.rs.reduce((s, r) => s + r, 0) / o.rs.length : null,
      weight: Math.abs(o.p) / mx,
    };
  });
}

/* ───────── standard keys ───────── */

export const bySetup: KeyFn = (t) => t.setupTag || 'Untagged';
/** Groups MNQZ2026 / MNQ1! / MNQ together as MNQ. */
export const bySymbol: KeyFn = (t) => symbolRoot(t.symbol);
export const bySide: KeyFn = (t) => t.side;
export const SIDE_ORDER = ['Long', 'Short'];
export const byMistake: KeyFn = (t) => t.mistakes ?? [];
export const byWeekday: KeyFn = (t) => DOW[dowOf(t.date)];
export const WEEKDAY_ORDER = DOW_ORDER;
export const byRating: KeyFn = (t) => (t.rating ? String(t.rating) : 'Unrated');
export const RATING_ORDER = ['5', '4', '3', '2', '1', 'Unrated'];
export const ratingLabel = (k: string) => (k === 'Unrated' ? 'Unrated' : `${k} / 5`);
export const byHour: KeyFn = (t) => {
  const m = mins(t.time);
  return m == null ? null : String(Math.floor(m / 60));
};
export const hourGroupLabel = (k: string) => hourLabel(+k);
export function hourOrder(ts: CalcTrade[]): string[] {
  return [...new Set(ts.map((t) => mins(t.time)).filter((v): v is number => v != null).map((v) => Math.floor(v / 60)))].sort((a, b) => a - b).map(String);
}

/** Mistake cost: P&L of trades carrying each mistake tag, worst first. */
export function mistakeCost(ts: CalcTrade[]): GroupRow[] {
  return group(ts, byMistake).sort((a, b) => a.pnl - b.pnl);
}

/** Distinct, sorted setup tags across trades. */
export function setupTags(ts: { setupTag?: string }[]): string[] {
  return [...new Set(ts.map((t) => t.setupTag).filter((s): s is string => !!s))].sort();
}
