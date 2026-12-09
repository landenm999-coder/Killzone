/**
 * Model adherence: which trades followed a detected TJR setup, which valid setups were skipped,
 * and how both groups performed.
 *
 * A trade is "in model" when
 *  1. it carries a setupId (logged from a setup), or
 *  2. its root (NQ/MNQ → NQ, ES/MES → ES) and direction match a setup and its entry time falls in
 *     the setup window [sweep time − slack, outcome time (or sweep + 4h if still open) + slack].
 * When several setups qualify, prefer one that actually triggered, then the closest trigger/arm time.
 *
 * A setup is "valid" (a real opportunity) once price traded into its entry zone: triggered, won or lost.
 * Armed setups that never filled, invalidated and expired ones are not counted as skipped.
 */
import type { Setup, SetupStage } from '@kz/core';
import type { CalcTrade } from './calc';
import { engineRoot } from './instruments';
import { stats, type Stats } from './stats';
import { zonedToEpoch } from './time';

export const VALID_STAGES: readonly SetupStage[] = ['triggered', 'won', 'lost'];
export const isValidSetup = (s: Setup) => VALID_STAGES.includes(s.stage);

const MIN = 60_000;
export const MATCH_SLACK_MS = 5 * MIN;
const OPEN_WINDOW_MS = 4 * 60 * MIN;

/** The setup's [start, end] epoch window for matching trades. */
export function setupWindow(s: Setup, slack = MATCH_SLACK_MS): [number, number] {
  const start = (s.sweep?.t ?? s.createdAt) - slack;
  const end = (s.closedAt ?? Math.max(s.updatedAt, s.createdAt + OPEN_WINDOW_MS)) + slack;
  return [start, end];
}

function triggerTime(s: Setup): number | undefined {
  return s.events?.find((e) => e.stage === 'triggered')?.t ?? s.events?.find((e) => e.stage === 'armed')?.t;
}

export interface TradeMatch {
  setupId: string | null;
  /** How the link was made. */
  via: 'linked' | 'matched' | null;
}

/** Match each trade to at most one setup. `tz` is the timezone trade times are written in. */
export function matchTrades(trades: CalcTrade[], setups: Setup[], tz: string): Map<string, TradeMatch> {
  const out = new Map<string, TradeMatch>();
  for (const t of trades) {
    if (t.setupId) {
      out.set(t.id, { setupId: t.setupId, via: 'linked' });
      continue;
    }
    const root = engineRoot(t.symbol);
    if (!root || !t.time) { out.set(t.id, { setupId: null, via: null }); continue; }
    const at = zonedToEpoch(t.date, t.time, tz);
    const dir = t.side === 'Long' ? 'long' : 'short';
    let best: Setup | null = null;
    let bestScore = Infinity;
    for (const s of setups) {
      if (s.root !== root || s.direction !== dir) continue;
      const [a, b] = setupWindow(s);
      if (at < a || at > b) continue;
      const ref = triggerTime(s) ?? s.createdAt;
      // Triggered setups win ties against setups that never filled.
      const score = Math.abs(at - ref) + (isValidSetup(s) ? 0 : 24 * 60 * MIN);
      if (score < bestScore) { best = s; bestScore = score; }
    }
    out.set(t.id, best ? { setupId: best.id, via: 'matched' } : { setupId: null, via: null });
  }
  return out;
}

export interface SkippedSetup {
  setup: Setup;
  /** Outcome in R if it had been taken at the model's entry with 1R risk: won → rr, lost → −1, open → null. */
  r: number | null;
}

export interface Adherence {
  inModel: CalcTrade[];
  outside: CalcTrade[];
  /** Trades that could not be checked (non NQ/ES instruments or no entry time). */
  unchecked: CalcTrade[];
  inStats: Stats;
  outStats: Stats;
  validSetups: Setup[];
  taken: Setup[];
  skipped: SkippedSetup[];
  /** taken / valid, null when no valid setups. */
  takeRate: number | null;
  /** in-model trades / checkable trades, null when none. */
  adherenceRate: number | null;
  /** Sum of R the skipped setups would have produced. */
  skippedR: number;
  matches: Map<string, TradeMatch>;
}

export function adherence(trades: CalcTrade[], setups: Setup[], tz: string): Adherence {
  const matches = matchTrades(trades, setups, tz);
  const inModel: CalcTrade[] = [], outside: CalcTrade[] = [], unchecked: CalcTrade[] = [];
  const takenIds = new Set<string>();
  for (const t of trades) {
    const m = matches.get(t.id)!;
    if (m.setupId) { inModel.push(t); takenIds.add(m.setupId); }
    else if (!engineRoot(t.symbol) || !t.time) unchecked.push(t);
    else outside.push(t);
  }
  const validSetups = setups.filter(isValidSetup);
  const taken = setups.filter((s) => takenIds.has(s.id));
  const skipped = validSetups
    .filter((s) => !takenIds.has(s.id))
    .map((s) => ({ setup: s, r: s.stage === 'won' ? s.rr ?? null : s.stage === 'lost' ? -1 : null }));
  const checkable = inModel.length + outside.length;
  return {
    inModel,
    outside,
    unchecked,
    inStats: stats(inModel),
    outStats: stats(outside),
    validSetups,
    taken,
    skipped,
    takeRate: validSetups.length ? validSetups.filter((s) => takenIds.has(s.id)).length / validSetups.length : null,
    adherenceRate: checkable ? inModel.length / checkable : null,
    skippedR: skipped.reduce((s, x) => s + (x.r ?? 0), 0),
    matches,
  };
}
