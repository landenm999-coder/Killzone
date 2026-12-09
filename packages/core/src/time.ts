/**
 * America/New_York clock utilities. All engine times are epoch ms UTC; everything that is
 * "session" logic converts to ET here, with DST handled by Intl (no hand-rolled DST rules).
 *
 * Performance: the ET offset only changes on whole hours, so it is cached per UTC hour.
 * etParts() is then plain arithmetic, cheap enough to call for every 1m bar.
 */
import type { Timeframe } from './types';

export const ET_TZ = 'America/New_York';
export const MINUTE_MS = 60_000;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 86_400_000;

/** Nominal bar length per timeframe. 4h and 1d buckets are anchored to the 18:00 ET trading day. */
export const TF_MS: Record<Timeframe, number> = {
  '1m': MINUTE_MS,
  '5m': 5 * MINUTE_MS,
  '15m': 15 * MINUTE_MS,
  '1h': HOUR_MS,
  '4h': 4 * HOUR_MS,
  '1d': DAY_MS,
};

/** CME Globex trading day: opens 18:00 ET, closes 17:00 ET the next calendar day. */
export const TRADING_DAY_OPEN_MIN = 18 * 60;
export const TRADING_DAY_CLOSE_MIN = 17 * 60;

let fmt: Intl.DateTimeFormat | null = null;
const offsetCache = new Map<number, number>();

function formatter(): Intl.DateTimeFormat {
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: ET_TZ,
      hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
  }
  return fmt;
}

/** Offset in ms such that ET wall-clock = t + offset (−4h in EDT, −5h in EST). */
export function etOffsetMs(t: number): number {
  const key = Math.floor(t / HOUR_MS);
  const hit = offsetCache.get(key);
  if (hit !== undefined) return hit;
  const probe = key * HOUR_MS;
  const parts = formatter().formatToParts(new Date(probe));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const hh = get('hour') % 24;
  const wall = Date.UTC(get('year'), get('month') - 1, get('day'), hh, get('minute'), get('second'));
  const off = wall - probe;
  if (offsetCache.size > 50_000) offsetCache.clear();
  offsetCache.set(key, off);
  return off;
}

export interface EtParts {
  y: number;
  /** 1–12 */
  m: number;
  d: number;
  hh: number;
  mm: number;
  /** 0 = Sunday … 6 = Saturday (ET calendar day). */
  dow: number;
  /** CME trading date (YYYY-MM-DD) this instant belongs to; 18:00 ET rolls to the next date. */
  tradingDate: string;
}

const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);

/** YYYY-MM-DD from UTC calendar fields of a Date. */
function ymd(dt: Date): string {
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}

export function etParts(t: number): EtParts {
  const wall = new Date(t + etOffsetMs(t));
  const hh = wall.getUTCHours();
  const mm = wall.getUTCMinutes();
  const td = hh >= 18 ? new Date(Date.UTC(wall.getUTCFullYear(), wall.getUTCMonth(), wall.getUTCDate() + 1)) : wall;
  return {
    y: wall.getUTCFullYear(),
    m: wall.getUTCMonth() + 1,
    d: wall.getUTCDate(),
    hh,
    mm,
    dow: wall.getUTCDay(),
    tradingDate: ymd(td),
  };
}

/** Minutes since ET midnight (0–1439). */
export function etMinuteOfDay(t: number): number {
  const wall = t + etOffsetMs(t);
  return Math.floor((((wall % DAY_MS) + DAY_MS) % DAY_MS) / MINUTE_MS);
}

/** ET calendar date (YYYY-MM-DD) of an instant. */
export function etDate(t: number): string {
  return ymd(new Date(t + etOffsetMs(t)));
}

/** "HH:MM" ET of an instant. */
export function formatEtTime(t: number): string {
  const p = etParts(t);
  return `${pad2(p.hh)}:${pad2(p.mm)}`;
}

/** "YYYY-MM-DD HH:MM" ET of an instant. */
export function formatEt(t: number): string {
  return `${etDate(t)} ${formatEtTime(t)}`;
}

/**
 * ET wall-clock → epoch ms. For the non-existent spring-forward hour the result lands one hour
 * later; for the repeated fall-back hour it returns the first (EDT) occurrence.
 */
export function etToEpoch(y: number, m: number, d: number, hh = 0, mm = 0): number {
  const wall = Date.UTC(y, m - 1, d, hh, mm);
  // The offset a day either side covers both candidates around any DST transition.
  const before = etOffsetMs(wall - DAY_MS);
  const after = etOffsetMs(wall + DAY_MS);
  let best: number | null = null;
  for (const off of before === after ? [before] : [before, after]) {
    const t = wall - off;
    if (etOffsetMs(t) === off && (best === null || t < best)) best = t;
  }
  // No valid candidate = wall time inside the spring-forward gap: apply the pre-transition offset.
  return best ?? wall - before;
}

/** Parse "YYYY-MM-DD". */
export function parseDate(date: string): { y: number; m: number; d: number } {
  const [y, m, d] = date.split('-').map(Number);
  return { y, m, d };
}

/** Parse "HH:MM" into minutes since midnight. */
export function parseHHMM(s: string): number {
  const [h, m] = s.split(':').map(Number);
  return h * 60 + (m || 0);
}

/** Epoch ms of `date` at ET "HH:MM" (or minutes). */
export function etDateTimeToEpoch(date: string, time: string | number): number {
  const { y, m, d } = parseDate(date);
  const mins = typeof time === 'number' ? time : parseHHMM(time);
  return etToEpoch(y, m, d, Math.floor(mins / 60), mins % 60);
}

/** Shift a YYYY-MM-DD date by n calendar days. */
export function addDays(date: string, n: number): string {
  const { y, m, d } = parseDate(date);
  return ymd(new Date(Date.UTC(y, m - 1, d + n)));
}

/** Day of week of a YYYY-MM-DD date (0 = Sunday). */
export function dayOfWeek(date: string): number {
  const { y, m, d } = parseDate(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** Next Mon–Fri date after `date`. Exchange holidays are not modelled. */
export function nextTradingDate(date: string): string {
  let d = addDays(date, 1);
  while (dayOfWeek(d) === 0 || dayOfWeek(d) === 6) d = addDays(d, 1);
  return d;
}

export function prevTradingDate(date: string): string {
  let d = addDays(date, -1);
  while (dayOfWeek(d) === 0 || dayOfWeek(d) === 6) d = addDays(d, -1);
  return d;
}

/** Trading date of an instant (18:00 ET starts the next date). */
export function tradingDateOf(t: number): string {
  return etParts(t).tradingDate;
}

/** [start, end): 18:00 ET of the previous calendar day → 17:00 ET of `date`. */
export function tradingDayBounds(date: string): { start: number; end: number } {
  return {
    start: etDateTimeToEpoch(addDays(date, -1), TRADING_DAY_OPEN_MIN),
    end: etDateTimeToEpoch(date, TRADING_DAY_CLOSE_MIN),
  };
}

const dayStartCache = new Map<string, { start: number; end: number }>();

/** Cached trading-day bounds for the trading date containing t. */
export function tradingDayOf(t: number): { date: string; start: number; end: number } {
  const date = tradingDateOf(t);
  let b = dayStartCache.get(date);
  if (!b) {
    b = tradingDayBounds(date);
    if (dayStartCache.size > 10_000) dayStartCache.clear();
    dayStartCache.set(date, b);
  }
  return { date, start: b.start, end: b.end };
}

/** Monday (YYYY-MM-DD) of the trading week containing a trading date. */
export function tradingWeekKey(date: string): string {
  const dow = dayOfWeek(date);
  const back = dow === 0 ? 6 : dow - 1;
  return addDays(date, -back);
}

/**
 * CME equity futures hours: Sunday 18:00 ET → Friday 17:00 ET, with a daily 17:00–18:00 halt.
 * Holidays are not modelled.
 */
export function isFuturesOpen(t: number): boolean {
  const p = etParts(t);
  const min = p.hh * 60 + p.mm;
  if (min >= TRADING_DAY_CLOSE_MIN && min < TRADING_DAY_OPEN_MIN) return false;
  const tdDow = dayOfWeek(p.tradingDate);
  return tdDow >= 1 && tdDow <= 5;
}

/** US equities incl. extended hours (proxies QQQ/SPY): Mon–Fri 04:00–20:00 ET. */
export function isProxyOpen(t: number): boolean {
  const p = etParts(t);
  const min = p.hh * 60 + p.mm;
  return p.dow >= 1 && p.dow <= 5 && min >= 4 * 60 && min < 20 * 60;
}
