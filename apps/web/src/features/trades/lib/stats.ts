/**
 * Performance statistics. The core fields reproduce the legacy journal's `stats(ts)`
 * byte-for-byte in meaning; extra fields (fees, R expectancy, day extremes, recovery) are additive.
 * Input must be chronological (use `withCalc`).
 */
import type { CalcTrade } from './calc';

export interface CurvePoint {
  /** Cumulative P&L after this trade. */
  v: number;
  /** Drawdown from running peak after this trade (≤ 0). */
  dd: number;
  t: CalcTrade;
}

export interface DayPnl {
  date: string;
  pnl: number;
  n: number;
  w: number;
  l: number;
}

export interface Stats {
  n: number;
  /** Winners / losers (pnl > 0 / < 0). Scratches count in n only. */
  w: number;
  l: number;
  scratch: number;
  net: number;
  gross: number;
  fees: number;
  /** w / (w + l). 0 when no decided trades. */
  wr: number;
  /** sum(win) / |sum(loss)|; Infinity if no losses but wins; 0 if nothing. */
  pf: number;
  /** Average win / average loss (loss negative). */
  aw: number;
  al: number;
  /** aw / −al, null if no losses. */
  winLoss: number | null;
  /** Net / n. */
  exp: number;
  /** Max drawdown from peak of the trade-by-trade equity curve, starting at 0 (≤ 0). */
  dd: number;
  /** Max drawdown as a fraction of the peak equity before it, when a balance is known. */
  ddPct: number | null;
  curve: CurvePoint[];
  /** Current streak: +n wins, −n losses, 0 none. */
  cur: number;
  /** Longest win streak / longest loss streak (both positive). */
  bw: number;
  bl: number;
  /** Average R over trades with a stop. null if none. */
  ar: number | null;
  /** Sum of R over trades with a stop. */
  totalR: number;
  rCount: number;
  /** Average hold in minutes over trades with both times. */
  hold: number | null;
  holdWin: number | null;
  holdLoss: number | null;
  /** Largest win (≥ 0) / largest loss (≤ 0). */
  big: number;
  worst: number;
  days: DayPnl[];
  /** Green days / trading days. */
  dwr: number;
  bestDay: DayPnl | null;
  worstDay: DayPnl | null;
  /** Peak cumulative P&L (≥ 0, since curve starts at 0). */
  peak: number;
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);

export function stats(ts: CalcTrade[], startBalance = 0): Stats {
  const w = ts.filter((t) => t.pnl > 0);
  const l = ts.filter((t) => t.pnl < 0);
  const sw = w.reduce((s, t) => s + t.pnl, 0);
  const sl = l.reduce((s, t) => s + t.pnl, 0);

  let eq = 0, pk = 0, dd = 0, cur = 0, bw = 0, bl = 0, ddPct: number | null = null;
  const curve: CurvePoint[] = ts.map((t) => {
    eq += t.pnl;
    pk = Math.max(pk, eq);
    const d = eq - pk;
    if (d < dd) dd = d;
    if (startBalance > 0) {
      const p = d / (startBalance + pk);
      if (ddPct == null || p < ddPct) ddPct = p;
    }
    if (t.pnl > 0) { cur = cur > 0 ? cur + 1 : 1; bw = Math.max(bw, cur); }
    else if (t.pnl < 0) { cur = cur < 0 ? cur - 1 : -1; bl = Math.max(bl, -cur); }
    return { v: eq, dd: d, t };
  });

  const rs = ts.filter((t) => t.r != null).map((t) => t.r as number);
  const days = dailyPnl(ts);
  const green = days.filter((d) => d.pnl > 0).length;
  let bestDay: DayPnl | null = null, worstDay: DayPnl | null = null;
  for (const d of days) {
    if (!bestDay || d.pnl > bestDay.pnl) bestDay = d;
    if (!worstDay || d.pnl < worstDay.pnl) worstDay = d;
  }
  const holds = (xs: CalcTrade[]) => avg(xs.filter((t) => t.hold != null).map((t) => t.hold as number));

  return {
    n: ts.length,
    w: w.length,
    l: l.length,
    scratch: ts.length - w.length - l.length,
    net: sw + sl,
    gross: ts.reduce((s, t) => s + t.gross, 0),
    fees: ts.reduce((s, t) => s + (+(t.fees ?? 0) || 0), 0),
    wr: w.length + l.length ? w.length / (w.length + l.length) : 0,
    pf: sl ? sw / -sl : sw ? Infinity : 0,
    aw: w.length ? sw / w.length : 0,
    al: l.length ? sl / l.length : 0,
    winLoss: l.length && w.length ? sw / w.length / (-sl / l.length) : null,
    exp: ts.length ? (sw + sl) / ts.length : 0,
    dd,
    ddPct: startBalance > 0 ? ddPct ?? 0 : null,
    curve,
    cur,
    bw,
    bl,
    ar: avg(rs),
    totalR: rs.reduce((s, r) => s + r, 0),
    rCount: rs.length,
    hold: holds(ts),
    holdWin: holds(w),
    holdLoss: holds(l),
    big: w.length ? Math.max(...w.map((t) => t.pnl)) : 0,
    worst: l.length ? Math.min(...l.map((t) => t.pnl)) : 0,
    days,
    dwr: days.length ? green / days.length : 0,
    bestDay,
    worstDay,
    peak: pk,
  };
}

/** P&L per trading date, oldest first. */
export function dailyPnl(ts: CalcTrade[]): DayPnl[] {
  const m = new Map<string, DayPnl>();
  for (const t of ts) {
    const d = m.get(t.date) ?? { date: t.date, pnl: 0, n: 0, w: 0, l: 0 };
    d.pnl += t.pnl;
    d.n++;
    if (t.pnl > 0) d.w++;
    else if (t.pnl < 0) d.l++;
    m.set(t.date, d);
  }
  return [...m.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Current streak label: `3W`, `2L`, `—`. */
export function streakLabel(cur: number): string {
  return cur > 0 ? `${cur}W` : cur < 0 ? `${-cur}L` : '—';
}

/** Daily-loss status for a day's net vs a positive limit (legacy meter thresholds 60% / 100%). */
export function dailyLossStatus(dayNet: number, limit: number | undefined | null) {
  if (!limit || limit <= 0) return null;
  const used = dayNet < 0 ? Math.min(1, -dayNet / limit) : 0;
  return {
    limit,
    used,
    remaining: Math.max(0, limit + Math.min(dayNet, 0)),
    level: (used >= 1 ? 'hit' : used >= 0.6 ? 'warn' : 'ok') as 'hit' | 'warn' | 'ok',
  };
}
