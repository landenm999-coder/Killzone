/**
 * Backtester (SPEC §4.3). Replays the same state machine bar by bar: runEngine's setup machine
 * is strictly causal (every transition at bar i reads bars ≤ i only; the no-lookahead test proves
 * running to any asOf equals the prefix of the full run), so one pass over the history is
 * equivalent to calling the engine at every bar, at a fraction of the cost.
 *
 * Trades = setups that triggered and resolved (won/lost, incl. day-end closes). One position
 * per setup, `contracts` contracts, `fees` dollars per contract round trip.
 */
import {
  INSTRUMENTS, WEEKDAY_NAMES, dayOfWeek, tradingDateOf, type BacktestGroupStats, type BacktestResult,
  type BacktestStats, type BacktestTrade, type EngineInput, type Root, type Setup, type SetupStage, type TradeSymbol,
} from '@kz/core';
import { runEngine } from './engine';
import { scoreBucket } from './scoring';

export interface BacktestInput extends EngineInput {
  /** Dollars per contract per round trip (default 0). */
  fees?: number;
  /** Contracts per trade (default 1). */
  contracts?: number;
  /** Which contract to price each root with (default full-size NQ / ES). */
  symbols?: Partial<Record<Root, TradeSymbol>>;
}

export function backtest(input: BacktestInput): BacktestResult {
  const snap = runEngine(input);
  const fees = input.fees ?? 0;
  const contracts = input.contracts ?? 1;
  const trades: BacktestTrade[] = [];
  for (const s of snap.setups) {
    const t = toTrade(s, input.symbols?.[s.root] ?? s.root, contracts, fees);
    if (t) trades.push(t);
  }
  trades.sort((a, b) => a.exitT - b.exitT || a.entryT - b.entryT || (a.setupId < b.setupId ? -1 : 1));
  return { setups: snap.setups, trades, stats: computeStats(snap.setups, trades) };
}

/** A resolved setup as a trade, or null if it never filled or is still open. */
export function toTrade(s: Setup, symbol: TradeSymbol, contracts: number, feePerContract: number): BacktestTrade | null {
  if (s.stage !== 'won' && s.stage !== 'lost') return null;
  const trig = s.events.find((e) => e.stage === 'triggered');
  const out = s.events[s.events.length - 1];
  if (!trig || s.entry === undefined || s.stop === undefined || s.exitPrice === undefined) return null;
  const spec = INSTRUMENTS[symbol];
  const sign = s.direction === 'long' ? 1 : -1;
  const points = (s.exitPrice - s.entry) * sign;
  const risk = Math.abs(s.entry - s.stop);
  const fee = feePerContract * contracts;
  const date = s.tradingDate ?? tradingDateOf(s.sweep.t);
  return {
    setupId: s.id,
    root: s.root,
    symbol,
    tf: s.tf,
    direction: s.direction,
    tradingDate: date,
    weekday: WEEKDAY_NAMES[dayOfWeek(date)],
    session: s.session,
    levelKind: s.sweep.level.kind,
    score: s.score,
    scoreBucket: scoreBucket(s.score),
    entryT: trig.t,
    exitT: out.t,
    entry: s.entry,
    exit: s.exitPrice,
    stop: s.stop,
    target: s.targets[0]?.price ?? s.exitPrice,
    rr: s.rr ?? 0,
    outcome: s.stage,
    r: risk > 0 ? Math.round((points / risk) * 100) / 100 : 0,
    points,
    contracts,
    fees: fee,
    pnl: Math.round((points * spec.pointValue * contracts - fee) * 100) / 100,
  };
}

export function groupStats(trades: readonly BacktestTrade[]): BacktestGroupStats {
  let wins = 0;
  let totalR = 0;
  let net = 0;
  let gp = 0;
  let gl = 0;
  for (const t of trades) {
    if (t.outcome === 'won') wins++;
    totalR += t.r;
    net += t.pnl;
    if (t.pnl > 0) gp += t.pnl;
    else gl -= t.pnl;
  }
  const n = trades.length;
  const r2 = (x: number) => Math.round(x * 100) / 100;
  return {
    trades: n,
    wins,
    losses: n - wins,
    winRate: n ? r2(wins / n) : 0,
    avgR: n ? r2(totalR / n) : 0,
    totalR: r2(totalR),
    expectancyR: n ? r2(totalR / n) : 0,
    expectancyUsd: n ? r2(net / n) : 0,
    netPnl: r2(net),
    grossProfit: r2(gp),
    grossLoss: r2(gl),
    profitFactor: gl > 0 ? r2(gp / gl) : null,
  };
}

function by(trades: readonly BacktestTrade[], key: (t: BacktestTrade) => string): Record<string, BacktestGroupStats> {
  const groups = new Map<string, BacktestTrade[]>();
  for (const t of trades) {
    const k = key(t);
    const g = groups.get(k);
    if (g) g.push(t);
    else groups.set(k, [t]);
  }
  const out: Record<string, BacktestGroupStats> = {};
  for (const k of [...groups.keys()].sort()) out[k] = groupStats(groups.get(k)!);
  return out;
}

/** Max peak-to-trough drop of a cumulative series. */
function maxDrawdown(xs: readonly number[]): number {
  let cum = 0;
  let peak = 0;
  let dd = 0;
  for (const x of xs) {
    cum += x;
    if (cum > peak) peak = cum;
    if (peak - cum > dd) dd = peak - cum;
  }
  return Math.round(dd * 100) / 100;
}

export function computeStats(setups: readonly Setup[], trades: readonly BacktestTrade[]): BacktestStats {
  const byStage: Partial<Record<SetupStage, number>> = {};
  for (const s of setups) byStage[s.stage] = (byStage[s.stage] ?? 0) + 1;
  const wins = trades.filter((t) => t.outcome === 'won');
  const losses = trades.filter((t) => t.outcome === 'lost');
  const avg = (xs: BacktestTrade[]) => (xs.length ? Math.round((xs.reduce((a, t) => a + t.r, 0) / xs.length) * 100) / 100 : 0);
  return {
    ...groupStats(trades),
    setups: setups.length,
    byStage,
    avgWinR: avg(wins),
    avgLossR: avg(losses),
    maxDrawdownUsd: maxDrawdown(trades.map((t) => t.pnl)),
    maxDrawdownR: maxDrawdown(trades.map((t) => t.r)),
    bySession: by(trades, (t) => t.session ?? 'none'),
    byLevelKind: by(trades, (t) => t.levelKind),
    byScoreBucket: by(trades, (t) => t.scoreBucket),
    byDirection: by(trades, (t) => t.direction),
    byWeekday: by(trades, (t) => t.weekday),
    byRoot: by(trades, (t) => t.root),
  };
}
