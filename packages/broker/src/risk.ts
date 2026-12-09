/**
 * Prop-firm risk engine. Pure: same inputs → same output, no Date.now().
 *
 *   computeRiskStatus(account, trades, now, opts?) → RiskReport (a superset of core RiskStatus)
 *
 * `trades` must already be the account's trades (see `tradesForAccount`). Only closed
 * journal trades are known here, so "intraday" peaks are realized-balance peaks plus the
 * optional live `unrealizedPnl` the caller passes from a broker feed.
 */
import type { Account, RiskRules, RiskStatus, Trade } from '@kz/core';
import { miniEquivalent, round2, tradePnl } from './pnl';
import { ET, hhmmToMin, minToHhmm, toEtMinutes, tradingDate, zonedParts } from './time';

export interface RiskOptions {
  /** IANA zone the journal's "HH:MM" trade times are written in (settings.ui.timezone). Default ET. */
  timezone?: string;
  /** Open (unrealized) P&L right now, from a broker/paper position. Counts toward daily loss and drawdown. */
  unrealizedPnl?: number;
  /** Positions open right now (for flat-by and max-contract checks). */
  openPositions?: { symbol: string; qty: number }[];
  /** Fraction of a limit used at which a warning is raised. Default 0.75. */
  warnAt?: number;
  /** Minutes before flat-by time to start warning. Default 15. */
  flatByWarnMinutes?: number;
}

export type RiskState = 'ok' | 'warn' | 'breach' | 'failed' | 'passed';

export interface RiskBreach {
  rule: keyof RiskRules | string;
  message: string;
  severity: 'warn' | 'breach';
  date?: string;
}

export interface DaySummary {
  date: string;
  pnl: number;
  trades: number;
  /** Balance after the day's last trade. */
  endBalance: number;
  /** Worst running P&L within the day. */
  worstPnl: number;
  /** Drawdown floor in force when the day opened (EOD / static modes) or at the day's end (intraday). */
  floor?: number;
  dailyLossHit: boolean;
  /** Peak concurrent size in mini-equivalents. */
  maxContracts: number;
  /** A trade closed after the flat-by time. */
  lateExit: boolean;
  closed: boolean;
}

export interface RiskReport extends RiskStatus {
  breaches: RiskBreach[];
  state: RiskState;
  tradingDate: string;
  startBalance: number;
  /** balance + unrealizedPnl */
  equity: number;
  totalPnl: number;
  tradesToday: number;
  floorLocked: boolean;
  /** 0..1+ of each limit consumed. */
  dailyLossUsed?: number;
  drawdownUsed?: number;
  profitProgress?: number;
  bestDay?: { date: string; pnl: number };
  /** Best day as % of total profit. */
  consistencyActual?: number;
  /** Extra profit (on other days) needed for the best day to satisfy the rule. */
  consistencyNeed?: number;
  maxContractsToday: number;
  /** Size open right now, mini-equivalents. */
  openContracts: number;
  /** Minutes until flat-by on the current trading day (negative once past). */
  flatByMinutesLeft?: number;
  passed: boolean;
  failedAt?: { date: string; rule: string; message: string };
  days: DaySummary[];
}

const money = (n: number) =>
  `${n < 0 ? '−' : ''}$${Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;

/**
 * The trades that belong to an account. Journal trades without an accountId belong to
 * the default account (the paper account unless the user chose another).
 */
export function tradesForAccount(trades: Trade[], account: Pick<Account, 'id'>, defaultAccountId?: string): Trade[] {
  return trades.filter((t) => (t.accountId ? t.accountId === account.id : account.id === defaultAccountId));
}

interface Ordered {
  t: Trade;
  pnl: number;
  /** Exit minute in ET (NaN when unknown). */
  exitEt: number;
  entryEt: number;
}

function order(trades: Trade[], tz: string): Ordered[] {
  return trades
    .map((t) => ({
      t,
      pnl: tradePnl(t),
      exitEt: toEtMinutes(t.date, t.exitTime ?? t.time ?? '', tz),
      entryEt: toEtMinutes(t.date, t.time ?? '', tz),
    }))
    .sort((a, b) => {
      if (a.t.date !== b.t.date) return a.t.date < b.t.date ? -1 : 1;
      const ae = Number.isNaN(a.exitEt) ? Infinity : a.exitEt;
      const be = Number.isNaN(b.exitEt) ? Infinity : b.exitEt;
      if (ae !== be) return ae - be;
      return (a.t.createdAt ?? 0) - (b.t.createdAt ?? 0);
    });
}

/** Peak concurrent mini-equivalent size from entry/exit times; untimed trades count on their own. */
export function peakConcurrent(items: { symbol: string; qty: number; entryEt: number; exitEt: number }[]): number {
  let peak = 0;
  const ev: [number, number][] = [];
  for (const it of items) {
    const size = miniEquivalent(it.symbol, it.qty);
    if (Number.isNaN(it.entryEt) || Number.isNaN(it.exitEt)) {
      peak = Math.max(peak, size);
      continue;
    }
    // Overnight wrap (entry before 18:00 crossing) — treat exit < entry as next day.
    const exit = it.exitEt < it.entryEt ? it.exitEt + 1440 : it.exitEt;
    ev.push([it.entryEt, size], [exit, -size]);
  }
  // Exits before entries at the same minute (closing one and opening the next is not concurrent).
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  let cur = 0;
  for (const [, d] of ev) {
    cur += d;
    peak = Math.max(peak, cur);
  }
  return round2(peak);
}

/** ET minutes relative to the futures day (18:00 ET = 0) so evening exits are "early", not "late". */
const sessionMinute = (etMin: number) => (etMin >= 18 * 60 ? etMin - 18 * 60 : etMin + 6 * 60);

export function computeRiskStatus(account: Account, trades: Trade[], now: number, opts: RiskOptions = {}): RiskReport {
  const r = account.rules;
  const tz = opts.timezone ?? ET;
  const warnAt = opts.warnAt ?? 0.75;
  const start = account.startBalance;
  const today = tradingDate(now);
  const unreal = opts.unrealizedPnl ?? 0;
  const dd = r.drawdownMode !== 'none' && r.maxDrawdown && r.maxDrawdown > 0 ? r.maxDrawdown : undefined;
  const lockHigh = r.drawdownLockAt !== undefined ? start + r.drawdownLockAt : Infinity;
  const floorFor = (peak: number) => (dd === undefined ? undefined : r.drawdownMode === 'static' ? start - dd : Math.min(peak, lockHigh) - dd);
  const flatByMin = hhmmToMin(r.flatBy);

  const rows = order(trades, tz);
  const days: DaySummary[] = [];
  const breaches: RiskBreach[] = [];
  let failedAt: RiskReport['failedAt'];

  let balance = start;
  let peakEod = start; // high-water of closed-day balances
  let peakIntra = start; // high-water of running realized balance
  let maxBalance = start;

  let i = 0;
  while (i < rows.length) {
    const date = rows[i].t.date;
    const closed = date !== today;
    const dayFloorEod = floorFor(peakEod);
    let dayPnl = 0;
    let worst = 0;
    let n = 0;
    let lateExit = false;
    const sized: Parameters<typeof peakConcurrent>[0] = [];
    for (; i < rows.length && rows[i].t.date === date; i++) {
      const row = rows[i];
      balance = round2(balance + row.pnl);
      dayPnl = round2(dayPnl + row.pnl);
      worst = Math.min(worst, dayPnl);
      maxBalance = Math.max(maxBalance, balance);
      peakIntra = Math.max(peakIntra, balance);
      n++;
      sized.push({ symbol: row.t.symbol, qty: row.t.qty, entryEt: row.entryEt, exitEt: row.exitEt });
      if (!Number.isNaN(flatByMin) && !Number.isNaN(row.exitEt) && sessionMinute(row.exitEt) > sessionMinute(flatByMin)) {
        lateExit = true;
      }
      const floorNow = r.drawdownMode === 'trailing-intraday' ? floorFor(peakIntra) : dayFloorEod;
      if (floorNow !== undefined && balance <= floorNow && !failedAt) {
        failedAt = {
          date,
          rule: 'maxDrawdown',
          message: `Balance ${money(balance)} hit the drawdown floor ${money(floorNow)}`,
        };
      }
    }
    if (closed) peakEod = Math.max(peakEod, balance);
    const maxC = peakConcurrent(sized);
    const dailyLossHit = r.dailyLossLimit !== undefined && worst <= -r.dailyLossLimit;
    days.push({
      date,
      pnl: dayPnl,
      trades: n,
      endBalance: balance,
      worstPnl: worst,
      floor: r.drawdownMode === 'trailing-intraday' ? floorFor(peakIntra) : dayFloorEod,
      dailyLossHit,
      maxContracts: maxC,
      lateExit,
      closed,
    });
    if (closed) {
      if (r.maxContracts !== undefined && maxC > r.maxContracts)
        breaches.push({ rule: 'maxContracts', severity: 'warn', date, message: `${date}: traded ${maxC} contracts (max ${r.maxContracts})` });
      if (lateExit)
        breaches.push({ rule: 'flatBy', severity: 'warn', date, message: `${date}: closed a trade after ${r.flatBy} ET` });
    }
  }

  const todayRow = days.find((d) => d.date === today);
  const dayPnl = todayRow?.pnl ?? 0;
  const liveDayPnl = round2(dayPnl + unreal);
  const equity = round2(balance + unreal);
  const totalPnl = round2(balance - start);

  // ── Drawdown ─────────────────────────────────────────────
  let peakBalance: number;
  let drawdownFloor: number | undefined;
  if (r.drawdownMode === 'trailing-intraday') {
    peakBalance = Math.max(peakIntra, equity);
    drawdownFloor = floorFor(peakBalance);
  } else if (r.drawdownMode === 'trailing-eod') {
    peakBalance = peakEod;
    drawdownFloor = floorFor(peakEod);
  } else {
    peakBalance = maxBalance;
    drawdownFloor = floorFor(start);
  }
  const floorLocked =
    dd !== undefined && r.drawdownMode !== 'static' && Number.isFinite(lockHigh) && peakBalance >= lockHigh;
  let drawdownRemaining: number | undefined;
  let drawdownUsed: number | undefined;
  if (drawdownFloor !== undefined && dd !== undefined) {
    drawdownRemaining = round2(equity - drawdownFloor);
    drawdownUsed = Math.max(0, 1 - drawdownRemaining / dd);
    if (equity <= drawdownFloor) {
      if (!failedAt)
        failedAt = { date: today, rule: 'maxDrawdown', message: `Equity ${money(equity)} hit the drawdown floor ${money(drawdownFloor)}` };
    } else if (drawdownUsed >= warnAt) {
      breaches.push({ rule: 'maxDrawdown', severity: 'warn', message: `${money(drawdownRemaining)} above the drawdown floor` });
    }
  }
  if (failedAt) breaches.unshift({ rule: failedAt.rule, severity: 'breach', date: failedAt.date, message: failedAt.message });

  // ── Daily loss ───────────────────────────────────────────
  let dailyLossRemaining: number | undefined;
  let dailyLossUsed: number | undefined;
  if (r.dailyLossLimit !== undefined && r.dailyLossLimit > 0) {
    dailyLossRemaining = round2(Math.max(0, r.dailyLossLimit + liveDayPnl));
    dailyLossUsed = Math.max(0, -liveDayPnl / r.dailyLossLimit);
    if (liveDayPnl <= -r.dailyLossLimit || todayRow?.dailyLossHit) {
      breaches.push({ rule: 'dailyLossLimit', severity: 'breach', date: today, message: `Daily loss limit ${money(r.dailyLossLimit)} hit — stop trading today` });
    } else if (dailyLossUsed >= warnAt) {
      breaches.push({ rule: 'dailyLossLimit', severity: 'warn', message: `${money(dailyLossRemaining)} left before the daily loss limit` });
    }
  }

  // ── Max contracts (today) ────────────────────────────────
  const openSize = (opts.openPositions ?? []).reduce((s, p) => s + miniEquivalent(p.symbol, Math.abs(p.qty)), 0);
  const maxContractsToday = round2(Math.max(todayRow?.maxContracts ?? 0, openSize));
  if (r.maxContracts !== undefined && maxContractsToday > r.maxContracts) {
    breaches.push({ rule: 'maxContracts', severity: 'breach', date: today, message: `${maxContractsToday} contracts on today (max ${r.maxContracts})` });
  }

  // ── Flat by ──────────────────────────────────────────────
  let flatByMinutesLeft: number | undefined;
  if (!Number.isNaN(flatByMin)) {
    const p = zonedParts(now, ET);
    const nowMin = p.hh * 60 + p.mm;
    const isTradingDay = p.dow >= 1 && p.dow <= 5;
    if (isTradingDay && nowMin < 18 * 60) {
      flatByMinutesLeft = flatByMin - nowMin;
      const warnMin = opts.flatByWarnMinutes ?? 15;
      if (flatByMinutesLeft <= 0 && openSize > 0) {
        breaches.push({ rule: 'flatBy', severity: 'breach', message: `Still in a position after ${r.flatBy} ET — flatten now` });
      } else if (flatByMinutesLeft > 0 && flatByMinutesLeft <= warnMin) {
        breaches.push({ rule: 'flatBy', severity: 'warn', message: `Flat by ${minToHhmm(flatByMin)} ET — ${flatByMinutesLeft} min` });
      }
    }
    if (todayRow?.lateExit) {
      breaches.push({ rule: 'flatBy', severity: 'breach', date: today, message: `Closed a trade after ${r.flatBy} ET today` });
    }
  }

  // ── Consistency ──────────────────────────────────────────
  let bestDay: RiskReport['bestDay'];
  for (const d of days) if (!bestDay || d.pnl > bestDay.pnl) bestDay = { date: d.date, pnl: d.pnl };
  let consistencyOk: boolean | undefined;
  let consistencyActual: number | undefined;
  let consistencyNeed: number | undefined;
  if (r.consistencyPct !== undefined && r.consistencyPct > 0 && bestDay && bestDay.pnl > 0 && totalPnl > 0) {
    consistencyActual = round2((bestDay.pnl / totalPnl) * 100);
    consistencyOk = consistencyActual <= r.consistencyPct;
    if (!consistencyOk) {
      consistencyNeed = round2(bestDay.pnl / (r.consistencyPct / 100) - totalPnl);
      breaches.push({
        rule: 'consistencyPct',
        severity: 'warn',
        message: `Best day is ${Math.round(consistencyActual)}% of profit (max ${r.consistencyPct}%) — ${money(consistencyNeed)} more on other days`,
      });
    }
  } else if (r.consistencyPct !== undefined && r.consistencyPct > 0 && totalPnl > 0) {
    consistencyOk = true;
  }

  // ── Profit target ────────────────────────────────────────
  let profitToTarget: number | undefined;
  let profitProgress: number | undefined;
  if (r.profitTarget !== undefined && r.profitTarget > 0) {
    profitToTarget = round2(Math.max(0, r.profitTarget - totalPnl));
    profitProgress = Math.max(0, totalPnl / r.profitTarget);
  }
  const passed = !failedAt && profitToTarget === 0 && consistencyOk !== false;

  const state: RiskState = failedAt
    ? 'failed'
    : breaches.some((b) => b.severity === 'breach')
      ? 'breach'
      : passed
        ? 'passed'
        : breaches.length
          ? 'warn'
          : 'ok';

  return {
    balance: round2(balance),
    dayPnl: liveDayPnl,
    peakBalance: round2(peakBalance),
    drawdownFloor: drawdownFloor === undefined ? undefined : round2(drawdownFloor),
    dailyLossRemaining,
    drawdownRemaining,
    profitToTarget,
    consistencyOk,
    breaches,
    state,
    tradingDate: today,
    startBalance: start,
    equity,
    totalPnl,
    tradesToday: todayRow?.trades ?? 0,
    floorLocked,
    dailyLossUsed,
    drawdownUsed,
    profitProgress,
    bestDay,
    consistencyActual,
    consistencyNeed,
    maxContractsToday,
    openContracts: round2(openSize),
    flatByMinutesLeft,
    passed,
    failedAt,
    days,
  };
}

/**
 * Pre-trade gate used before any order is sent (paper or live). Returns reasons the
 * order would break a rule; empty = allowed. Never auto-sends anything.
 */
export function preTradeCheck(report: RiskReport, rules: RiskRules, order: { symbol: string; qty: number }): string[] {
  const out: string[] = [];
  if (report.state === 'failed') out.push('Account has breached its drawdown — trading is closed.');
  if (report.breaches.some((b) => b.rule === 'dailyLossLimit' && b.severity === 'breach'))
    out.push('Daily loss limit hit — no new orders today.');
  if (rules.maxContracts !== undefined && report.openContracts + miniEquivalent(order.symbol, order.qty) > rules.maxContracts)
    out.push(`Order would exceed max contracts (${rules.maxContracts}).`);
  if (report.flatByMinutesLeft !== undefined && report.flatByMinutesLeft <= 0)
    out.push(`Past the flat-by time (${rules.flatBy} ET).`);
  return out;
}
