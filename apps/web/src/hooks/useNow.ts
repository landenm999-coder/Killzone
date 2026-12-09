'use client';
import { useSyncExternalStore } from 'react';
import * as live from '@/lib/live';

/**
 * Market clock (real time, or the replay clock in demo mode), quantised to
 * `step` ms of market time so components re-render only when the displayed
 * value can change. Never use Date.now() in UI.
 */
export function useNow(step = 1000): number {
  return useSyncExternalStore(
    (cb) => live.onClock(cb),
    () => Math.floor(live.now() / step) * step,
    () => 0,
  );
}
