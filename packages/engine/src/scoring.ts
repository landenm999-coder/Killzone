/**
 * Setup score 0–100 as an explicit checklist (shown in the UI). Each item has a max taken from
 * config.scoreWeights; "full marks" thresholds are expressed relative to other config values:
 *  - level: importance table (session/day/week > equal highs/lows > plain swings)
 *  - killzone: sweep inside a killzone (ICT time-and-price)
 *  - smt: NQ/ES divergence at the sweep
 *  - bias: HTF bias agrees with the trade (neutral gets a third)
 *  - displacement: full marks at 2 × dispBodyAtr
 *  - fvg: entry gap size vs ATR, full marks at 4 × minFvgAtr (BOS retest scores 0)
 *  - rr: full marks at 2 × minRR
 */
import { clamp, type Bias, type EntryZoneKind, type LevelKind, type ScoreItem } from '@kz/core';
import type { ResolvedConfig } from './config';

export interface ScoreInput {
  levelKind: LevelKind;
  levelLabel: string;
  sessionLabel: string | null;
  inKillzone: boolean;
  smt: boolean;
  bias: Bias;
  direction: 'long' | 'short';
  /** Displacement strength (body / ATR) of the MSS leg, once shifted. */
  dispStrength?: number;
  zoneKind?: EntryZoneKind;
  /** Entry zone size / ATR, once armed. */
  zoneAtr?: number;
  rr?: number;
}

const fmt1 = (x: number) => (Math.round(x * 10) / 10).toFixed(1);

export function scoreSetup(s: ScoreInput, cfg: ResolvedConfig): { score: number; breakdown: ScoreItem[] } {
  const w = cfg.scoreWeights;
  const items: ScoreItem[] = [];
  const add = (key: string, label: string, frac: number, max: number, ok: boolean) =>
    items.push({ key, label, points: Math.round(clamp(frac, 0, 1) * max), max, ok });

  const imp = cfg.levelImportance[s.levelKind] ?? 0;
  add('level', `Swept ${s.levelLabel}`, imp, w.level, imp >= (cfg.levelImportance.EQH ?? 0));
  add('killzone', s.inKillzone ? `In killzone (${s.sessionLabel})` : `Outside killzone${s.sessionLabel ? ` (${s.sessionLabel})` : ''}`, s.inKillzone ? 1 : 0, w.killzone, s.inKillzone);
  add('smt', s.smt ? 'SMT divergence' : 'No SMT divergence', s.smt ? 1 : 0, w.smt, s.smt);
  const want: Bias = s.direction === 'long' ? 'bull' : 'bear';
  const aligned = s.bias === want;
  add('bias', `HTF bias ${s.bias}`, aligned ? 1 : s.bias === 'neutral' ? 1 / 3 : 0, w.bias, aligned);
  if (s.dispStrength !== undefined) {
    add('displacement', `Displacement ${fmt1(s.dispStrength)}× ATR`, s.dispStrength / (2 * cfg.dispBodyAtr), w.displacement, s.dispStrength >= cfg.dispBodyAtr);
  } else add('displacement', 'Displacement (pending MSS)', 0, w.displacement, false);
  if (s.zoneKind && s.zoneKind !== 'BOS_RETEST' && s.zoneAtr !== undefined) {
    add('fvg', `${s.zoneKind} ${fmt1(s.zoneAtr)}× ATR`, s.zoneAtr / (4 * cfg.minFvgAtr), w.fvg, s.zoneAtr >= cfg.minFvgAtr);
  } else add('fvg', s.zoneKind === 'BOS_RETEST' ? 'Entry: BOS retest (no FVG)' : 'FVG (pending)', 0, w.fvg, false);
  if (s.rr !== undefined) add('rr', `R:R ${fmt1(s.rr)}`, s.rr / (2 * cfg.minRR), w.rr, s.rr >= cfg.minRR);
  else add('rr', 'R:R (pending)', 0, w.rr, false);

  const total = items.reduce((a, b) => a + b.max, 0);
  const pts = items.reduce((a, b) => a + b.points, 0);
  return { score: total > 0 ? Math.round((pts / total) * 100) : 0, breakdown: items };
}

/** Score bucket label used by stats. */
export function scoreBucket(score: number): string {
  if (score >= 80) return '80-100';
  if (score >= 60) return '60-79';
  if (score >= 40) return '40-59';
  return '0-39';
}
