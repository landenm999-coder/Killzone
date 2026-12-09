/**
 * Date helpers that never depend on the machine's timezone. Trade dates are `YYYY-MM-DD`
 * strings and times are `HH:MM` wall-clock in the trader's timezone (settings.ui.timezone).
 */
import { pad2 } from './format';

export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;
export const DOW_ORDER = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/** `2026-12-08` → day-of-week index 0 (Sun) … 6 (Sat). */
export function dowOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Add n days to a `YYYY-MM-DD` date. */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return `${x.getUTCFullYear()}-${pad2(x.getUTCMonth() + 1)}-${pad2(x.getUTCDate())}`;
}

/** First day of the month containing date, shifted by n months. `2026-12-08`, -1 → `2026-11-01`. */
export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${x.getUTCFullYear()}-${pad2(x.getUTCMonth() + 1)}`;
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Wall-clock parts of an instant in a timezone. */
export function zonedParts(t: number, tz: string) {
  const f = new Intl.DateTimeFormat('en-US', {
    timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(new Date(t))) p[x.type] = x.value;
  const hh = +p.hour % 24;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${pad2(hh)}:${p.minute}`, y: +p.year, m: +p.month, d: +p.day, hh, mm: +p.minute, ss: +p.second };
}

/** Today's date string in a timezone for an instant. */
export function dateIn(t: number, tz: string): string {
  return zonedParts(t, tz).date;
}

/** Epoch ms for wall-clock `date time` in `tz` (DST-correct). Missing time → 00:00. */
export function zonedToEpoch(date: string, time: string | undefined, tz: string): number {
  const [y, mo, d] = date.split('-').map(Number);
  const [hh, mm] = (time || '00:00').split(':').map(Number);
  const want = Date.UTC(y, mo - 1, d, hh || 0, mm || 0);
  let t = want;
  // Two passes converge across DST transitions.
  for (let i = 0; i < 2; i++) {
    const p = zonedParts(t, tz);
    const got = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm);
    t += want - got;
  }
  return t;
}

/** Hour bucket label from the legacy journal: 9 → `9–10am`, 12 → `12–1pm`, 23 → `11–12am`. */
export function hourLabel(h: number): string {
  const f = (x: number) => x % 12 || 12;
  return `${f(h)}–${f(h + 1)}${h + 1 < 12 || h + 1 >= 24 ? 'am' : 'pm'}`;
}

/** `Tue, Dec 8` style label from a date string, timezone-independent. */
export function shortDate(date: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }): string {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).toLocaleDateString('en-US', { ...opts, timeZone: 'UTC' });
}

export function longDate(date: string): string {
  return shortDate(date, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

export function monthLabel(month: string): string {
  return shortDate(month + '-01', { month: 'long', year: 'numeric' });
}
