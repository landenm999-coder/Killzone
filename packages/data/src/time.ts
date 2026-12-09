/** Small time helpers. All inputs/outputs are epoch ms UTC. No Date.now() here. */
import type { Timeframe } from '@kz/core';

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const TF_MS: Record<Timeframe, number> = {
  '1m': MINUTE,
  '5m': 5 * MINUTE,
  '15m': 15 * MINUTE,
  '1h': HOUR,
  '4h': 4 * HOUR,
  '1d': DAY,
};

export function floorTo(t: number, ms: number): number {
  return Math.floor(t / ms) * ms;
}

export function floorMinute(t: number): number {
  return floorTo(t, MINUTE);
}

const etFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  weekday: 'short',
});

const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export interface EtClock {
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
  ss: number;
  dow: number;
  /** Offset of ET from UTC in minutes (e.g. -300 for EST, -240 for EDT). */
  offsetMin: number;
}

/** Wall-clock parts in America/New_York (DST aware). */
export function etClock(t: number): EtClock {
  const parts: Record<string, string> = {};
  for (const p of etFmt.formatToParts(new Date(t))) parts[p.type] = p.value;
  const y = +parts.year, m = +parts.month, d = +parts.day, hh = +parts.hour, mm = +parts.minute, ss = +parts.second;
  const asUtc = Date.UTC(y, m - 1, d, hh, mm, ss);
  const offsetMin = Math.round((asUtc - floorTo(t, 1000)) / MINUTE);
  return { y, m, d, hh, mm, ss, dow: DOW[parts.weekday] ?? 0, offsetMin };
}

/** Epoch ms for a wall-clock time in America/New_York. */
export function etToUtc(y: number, m: number, d: number, hh: number, mm: number): number {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  // Two passes handle DST boundaries.
  let t = guess - etClock(guess).offsetMin * MINUTE;
  t = guess - etClock(t).offsetMin * MINUTE;
  return t;
}

/**
 * Futures trading date (CME Globex): the session that starts 18:00 ET belongs to the next calendar day.
 * Returns YYYY-MM-DD.
 */
export function tradingDate(t: number): string {
  const c = etClock(t + 6 * HOUR); // 18:00 ET rolls to next day
  return `${c.y}-${String(c.m).padStart(2, '0')}-${String(c.d).padStart(2, '0')}`;
}

/** Start (18:00 ET of the previous calendar day) of the trading day containing t. */
export function tradingDayStart(t: number): number {
  const c = etClock(t + 6 * HOUR);
  const prev = new Date(Date.UTC(c.y, c.m - 1, c.d - 1));
  return etToUtc(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate(), 18, 0);
}

/**
 * CME equity index futures hours: Sun 18:00 ET → Fri 17:00 ET, with a daily 17:00–18:00 ET halt.
 */
export function isFuturesOpen(t: number): boolean {
  const c = etClock(t);
  const mins = c.hh * 60 + c.mm;
  if (c.dow === 6) return false;
  if (c.dow === 0) return mins >= 18 * 60;
  if (c.dow === 5) return mins < 17 * 60;
  return mins < 17 * 60 || mins >= 18 * 60;
}

/** US equities (incl. extended hours) trade 04:00–20:00 ET Mon–Fri (holidays not modelled). */
export function isProxyOpen(t: number): boolean {
  const c = etClock(t);
  if (c.dow === 0 || c.dow === 6) return false;
  const mins = c.hh * 60 + c.mm;
  return mins >= 4 * 60 && mins < 20 * 60;
}
