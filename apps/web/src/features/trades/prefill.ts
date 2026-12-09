import type { LevelKind, Setup, Trade } from '@kz/core';
import { zonedParts } from './lib/time';

const LEVEL_TAG: Partial<Record<LevelKind, string>> = {
  ASIA_H: 'Asia sweep + MSS', ASIA_L: 'Asia sweep + MSS',
  LON_H: 'London sweep + MSS', LON_L: 'London sweep + MSS',
  PDH: 'PDH/PDL sweep', PDL: 'PDH/PDL sweep', PWH: 'PWH/PWL sweep', PWL: 'PWH/PWL sweep',
  EQH: 'EQH/EQL sweep', EQL: 'EQH/EQL sweep', NY_H: 'NY session sweep', NY_L: 'NY session sweep',
  SWING_H: 'Swing sweep + MSS', SWING_L: 'Swing sweep + MSS',
};

/**
 * TradeFormDialog `initial` for "Log trade from this setup": links the setup, uses the model's entry
 * and stop, the trigger (or arm) time in the trader's timezone, and a setup tag from the swept level.
 * `symbol` defaults to the root; pass 'MNQ'/'MES' if he trades micros.
 */
export function prefillFromSetup(s: Setup, tz: string, symbol?: string): Partial<Trade> {
  const t = s.events.find((e) => e.stage === 'triggered')?.t ?? s.events.find((e) => e.stage === 'armed')?.t ?? s.updatedAt;
  const p = zonedParts(t, tz);
  const zone = s.entryZone ? (s.entryZone.kind === 'FVG' ? ' · FVG' : s.entryZone.kind === 'IFVG' ? ' · IFVG' : ' · BOS retest') : '';
  return {
    setupId: s.id,
    symbol: symbol ?? s.root,
    side: s.direction === 'long' ? 'Long' : 'Short',
    entry: s.entry,
    stop: s.stop,
    date: p.date,
    time: p.time,
    setupTag: (LEVEL_TAG[s.sweep.level.kind] ?? 'TJR setup') + zone,
    source: 'setup',
  };
}
