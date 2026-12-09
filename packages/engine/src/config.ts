import type { EngineConfig, LevelKind, ScoreWeights, SessionWindow } from '@kz/core';

/**
 * TJR / ICT session windows in America/New_York. Killzones are where the model is traded:
 * London open, the NY AM session and the NY PM session. Asia builds the range that London and
 * NY raid; NY pre-open and lunch are tracked but not traded by default.
 */
export const DEFAULT_SESSIONS: SessionWindow[] = [
  { name: 'asia', label: 'Asia', start: '20:00', end: '00:00', killzone: false },
  { name: 'london', label: 'London', start: '02:00', end: '05:00', killzone: true },
  { name: 'nyPre', label: 'NY pre-open', start: '08:30', end: '09:30', killzone: false },
  { name: 'nyAM', label: 'NY AM', start: '09:30', end: '11:30', killzone: true },
  { name: 'nyLunch', label: 'NY lunch', start: '12:00', end: '13:30', killzone: false },
  { name: 'nyPM', label: 'NY PM', start: '13:30', end: '16:00', killzone: true },
];

/** Session / day / week levels: the "major" liquidity in TJR's model. */
export const MAJOR_LEVELS: LevelKind[] = ['PDH', 'PDL', 'PWH', 'PWL', 'ASIA_H', 'ASIA_L', 'LON_H', 'LON_L', 'NY_H', 'NY_L'];

export const DEFAULT_SCORE_WEIGHTS: ScoreWeights = {
  level: 25,
  killzone: 15,
  smt: 15,
  bias: 15,
  displacement: 10,
  fvg: 10,
  rr: 10,
};

/**
 * Every tuning number the engine uses lives here. Saved user configs may omit the optional
 * knobs; resolveConfig() fills them from this object.
 */
export const DEFAULT_ENGINE_CONFIG: Required<EngineConfig> = {
  sessions: DEFAULT_SESSIONS,
  entryTimeframes: ['1m', '5m'],
  // Plain swings are excluded by default to keep alerts to real session/day liquidity;
  // add 'SWING_H'/'SWING_L' to trade them (they score lower). See docs/DECISIONS.md.
  sweepableLevels: [...MAJOR_LEVELS, 'EQH', 'EQL'],
  swingLen: { '1m': 2, '5m': 2, '15m': 3, '1h': 2, '4h': 2 },
  eqToleranceTicks: 6,
  minFvgTicks: 4,
  dispBodyAtr: 1.5,
  maxBarsToShift: 20,
  maxBarsToTrigger: 30,
  entryMode: 'edge',
  stopPadTicks: 4,
  minRR: 2,
  killzoneOnly: true,
  requireSmt: false,
  requireBias: false,
  expireAtKillzoneEnd: true,

  atrLen: 14,
  dispBodyRatio: 0.6,
  dispMaxCandles: 3,
  minFvgAtr: 0.2,
  sweepReclaimBars: 1,
  maxBarsToArm: 3,
  invalidateOnLevelClose: true,
  closeAtDayEnd: true,
  targetLevels: [...MAJOR_LEVELS, 'EQH', 'EQL', 'SWING_H', 'SWING_L'],
  majorLevels: MAJOR_LEVELS,
  swingLevelTfs: ['5m', '15m'],
  swingLevelMaxAgeMin: 1440,
  eqLookbackMin: 720,
  eqMaxAgeMin: 1440,
  smtWindowBars: 10,
  biasTimeframes: ['1h', '4h'],
  levelImportance: {
    PWH: 1, PWL: 1,
    PDH: 0.9, PDL: 0.9,
    LON_H: 0.85, LON_L: 0.85,
    ASIA_H: 0.8, ASIA_L: 0.8,
    NY_H: 0.75, NY_L: 0.75,
    EQH: 0.7, EQL: 0.7,
    SWING_H: 0.4, SWING_L: 0.4,
    MIDNIGHT_OPEN: 0, NY_OPEN: 0,
  },
  scoreWeights: DEFAULT_SCORE_WEIGHTS,
  snapshotLookbackMin: 2160,
  fvgTrackBars: 1440,
  snapshotSwingTfs: ['1m', '5m', '15m'],
};

export type ResolvedConfig = Required<EngineConfig>;

/** Fill missing optional knobs from the defaults (shallow; nested tables merge one level). */
export function resolveConfig(cfg?: Partial<EngineConfig>): ResolvedConfig {
  const c = { ...DEFAULT_ENGINE_CONFIG } as ResolvedConfig;
  if (!cfg) return c;
  for (const [k, v] of Object.entries(cfg)) {
    if (v !== undefined) (c as unknown as Record<string, unknown>)[k] = v;
  }
  c.swingLen = { ...DEFAULT_ENGINE_CONFIG.swingLen, ...(cfg.swingLen ?? {}) };
  c.levelImportance = { ...DEFAULT_ENGINE_CONFIG.levelImportance, ...(cfg.levelImportance ?? {}) };
  c.scoreWeights = { ...DEFAULT_ENGINE_CONFIG.scoreWeights, ...(cfg.scoreWeights ?? {}) };
  return c;
}
