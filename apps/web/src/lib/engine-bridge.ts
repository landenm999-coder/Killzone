/**
 * Single import point for the detection engine inside the web app.
 * Uses @kz/engine when its exports are present; otherwise a tiny built-in fallback so demo mode
 * keeps working while the engine package is being built. Callers never import @kz/engine directly for these.
 */
import * as Engine from '@kz/engine';
import type { EngineConfig, EngineInput, EngineSnapshot, SessionWindow } from '@kz/core';
import { fallbackRunEngine } from './engine-fallback';

const E = Engine as unknown as Record<string, unknown>;

export const FALLBACK_SESSIONS: SessionWindow[] = [
  { name: 'asia', label: 'Asia', start: '20:00', end: '00:00', killzone: true },
  { name: 'london', label: 'London', start: '02:00', end: '05:00', killzone: true },
  { name: 'nyPre', label: 'NY pre-open', start: '08:30', end: '09:30', killzone: false },
  { name: 'nyAM', label: 'NY AM', start: '09:30', end: '11:30', killzone: true },
  { name: 'nyLunch', label: 'NY lunch', start: '12:00', end: '13:30', killzone: false },
  { name: 'nyPM', label: 'NY PM', start: '13:30', end: '16:00', killzone: true },
];

export const FALLBACK_ENGINE_CONFIG: EngineConfig = {
  sessions: FALLBACK_SESSIONS,
  entryTimeframes: ['1m', '5m'],
  sweepableLevels: ['PDH', 'PDL', 'PWH', 'PWL', 'ASIA_H', 'ASIA_L', 'LON_H', 'LON_L', 'NY_H', 'NY_L', 'EQH', 'EQL', 'SWING_H', 'SWING_L'],
  swingLen: { '1m': 2, '5m': 2, '15m': 3 },
  eqToleranceTicks: 4,
  minFvgTicks: 4,
  dispBodyAtr: 1.2,
  maxBarsToShift: 20,
  maxBarsToTrigger: 30,
  entryMode: 'edge',
  stopPadTicks: 4,
  minRR: 2,
  killzoneOnly: false,
  requireSmt: false,
  requireBias: false,
  expireAtKillzoneEnd: true,
};

/** True once @kz/engine exports runEngine. */
export function hasRealEngine(): boolean {
  return typeof E.runEngine === 'function';
}

export function defaultEngineConfig(): EngineConfig {
  const c = E.DEFAULT_ENGINE_CONFIG as EngineConfig | undefined;
  return c ? structuredCloneSafe(c) : structuredCloneSafe(FALLBACK_ENGINE_CONFIG);
}

export function runEngine(input: EngineInput): EngineSnapshot {
  const fn = E.runEngine as ((i: EngineInput) => EngineSnapshot) | undefined;
  return fn ? fn(input) : fallbackRunEngine(input);
}

function structuredCloneSafe<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}
