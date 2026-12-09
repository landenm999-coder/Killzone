import type { LevelKind, LiquiditySide } from '@kz/core';

export interface LevelInfo {
  kind: LevelKind;
  name: string;
  side: LiquiditySide;
  group: 'Day & week' | 'Sessions' | 'Structure' | 'Reference';
  what: string;
}

/** Liquidity levels the engine tracks (SPEC §4.1). */
export const LEVELS: LevelInfo[] = [
  { kind: 'PDH', name: 'Prior day high', side: 'buy', group: 'Day & week', what: 'High of the previous 18:00–17:00 ET session' },
  { kind: 'PDL', name: 'Prior day low', side: 'sell', group: 'Day & week', what: 'Low of the previous 18:00–17:00 ET session' },
  { kind: 'PWH', name: 'Prior week high', side: 'buy', group: 'Day & week', what: 'High of last week' },
  { kind: 'PWL', name: 'Prior week low', side: 'sell', group: 'Day & week', what: 'Low of last week' },
  { kind: 'ASIA_H', name: 'Asia high', side: 'buy', group: 'Sessions', what: 'High of the Asia session' },
  { kind: 'ASIA_L', name: 'Asia low', side: 'sell', group: 'Sessions', what: 'Low of the Asia session' },
  { kind: 'LON_H', name: 'London high', side: 'buy', group: 'Sessions', what: 'High of the London session' },
  { kind: 'LON_L', name: 'London low', side: 'sell', group: 'Sessions', what: 'Low of the London session' },
  { kind: 'NY_H', name: 'Prior NY high', side: 'buy', group: 'Sessions', what: 'High of the previous NY session' },
  { kind: 'NY_L', name: 'Prior NY low', side: 'sell', group: 'Sessions', what: 'Low of the previous NY session' },
  { kind: 'EQH', name: 'Equal highs', side: 'buy', group: 'Structure', what: '2+ swing highs within the equal-level tolerance' },
  { kind: 'EQL', name: 'Equal lows', side: 'sell', group: 'Structure', what: '2+ swing lows within the equal-level tolerance' },
  { kind: 'SWING_H', name: 'Swing high', side: 'buy', group: 'Structure', what: 'Unswept 5m/15m swing high (scores lower)' },
  { kind: 'SWING_L', name: 'Swing low', side: 'sell', group: 'Structure', what: 'Unswept 5m/15m swing low (scores lower)' },
  { kind: 'MIDNIGHT_OPEN', name: 'Midnight open', side: 'none', group: 'Reference', what: '00:00 ET price — premium above, discount below' },
  { kind: 'NY_OPEN', name: 'NY open', side: 'none', group: 'Reference', what: '09:30 ET price' },
];

export const DEFAULT_PLAYBOOK_RULES: string[] = [
  'Know the bias and the draw on liquidity before the open',
  'Trade only inside a killzone: London or NY AM',
  'No sweep of a marked level, no trade',
  'Wait for the MSS to close with displacement',
  'Enter on the retrace into the FVG, never on the break',
  'Stop beyond the sweep extreme. Never widen it',
  'At least 2R to the first target',
  'Two trades max. Stop for the day at the daily loss limit',
  'Flat five minutes before red-folder news',
];
