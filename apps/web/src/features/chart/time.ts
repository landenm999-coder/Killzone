import type { Timeframe } from '@kz/core';
import { etOffsetMin } from '@/features/desk/sessions';

export const TF_MS: Record<Timeframe, number> = {
  '1m': 60_000,
  '5m': 300_000,
  '15m': 900_000,
  '1h': 3_600_000,
  '4h': 14_400_000,
  '1d': 86_400_000,
};

const offCache = new Map<number, number>();
/** ET offset (ms) for instant t, cached per UTC hour. */
function etOffsetMs(t: number): number {
  const k = Math.floor(t / 3_600_000);
  let o = offCache.get(k);
  if (o === undefined) {
    o = etOffsetMin(t) * 60_000;
    offCache.set(k, o);
    if (offCache.size > 20_000) offCache.clear();
  }
  return o;
}

/**
 * lightweight-charts renders UTC. We feed it ET wall-clock seconds so the time
 * axis and crosshair read in New York time like every futures platform.
 */
export function toChartTime(t: number): number {
  return Math.floor((t + etOffsetMs(t)) / 1000);
}

/** Inverse of toChartTime (good to the minute). */
export function fromChartTime(s: number): number {
  const guess = s * 1000;
  return guess - etOffsetMs(guess - etOffsetMs(guess));
}
