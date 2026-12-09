/**
 * Local time helpers for the broker/risk package.
 *
 * TODO(swap): Agent A ships `etParts` in @kz/engine (and possibly ET utils in @kz/core).
 * Once those land, `etParts` here can delegate to them. The shape below matches the
 * documented @kz/engine signature so the swap is a one-line change. Kept local so
 * @kz/broker has no runtime dependency on the engine.
 */

export const ET = 'America/New_York';

export interface ZonedParts {
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
  /** 0 = Sunday … 6 = Saturday */
  dow: number;
}

const fmtCache = new Map<string, Intl.DateTimeFormat>();
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmtCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
    });
    fmtCache.set(tz, f);
  }
  return f;
}

const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function zonedParts(t: number, tz: string = ET): ZonedParts {
  const out: Record<string, string> = {};
  for (const p of fmt(tz).formatToParts(new Date(t))) out[p.type] = p.value;
  return {
    y: Number(out.year),
    m: Number(out.month),
    d: Number(out.day),
    hh: Number(out.hour) % 24,
    mm: Number(out.minute),
    dow: DOW[out.weekday] ?? 0,
  };
}

const pad = (n: number) => String(n).padStart(2, '0');
export const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Add calendar days to a YYYY-MM-DD string (UTC arithmetic, no DST issues). */
export function addDays(date: string, n: number): string {
  const [y, m, d] = date.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d) + n * 86_400_000;
  const x = new Date(t);
  return ymd(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate());
}

export function dowOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/**
 * CME futures trading date: the session that opens 18:00 ET belongs to the next day.
 * Weekend times roll forward to Monday.
 */
export function tradingDate(t: number): string {
  const p = zonedParts(t, ET);
  let date = ymd(p.y, p.m, p.d);
  if (p.hh >= 18) date = addDays(date, 1);
  let dow = dowOf(date);
  if (dow === 6) date = addDays(date, 2);
  else if (dow === 0) date = addDays(date, 1);
  return date;
}

/** Same shape as the documented @kz/engine `etParts`. */
export function etParts(t: number): ZonedParts & { tradingDate: string } {
  return { ...zonedParts(t, ET), tradingDate: tradingDate(t) };
}

/** "HH:MM" → minutes since midnight. Returns NaN for malformed input. */
export function hhmmToMin(s: string | undefined): number {
  if (!s) return NaN;
  const m = /^(\d{1,2}):(\d{2})/.exec(s.trim());
  if (!m) return NaN;
  return Number(m[1]) * 60 + Number(m[2]);
}

export const minToHhmm = (n: number) => `${pad(Math.floor(n / 60) % 24)}:${pad(n % 60)}`;

/** Epoch ms for a wall-clock date + "HH:MM" in an IANA zone (DST-correct). */
export function zonedToEpoch(date: string, hhmm: string, tz: string = ET): number {
  const [y, m, d] = date.split('-').map(Number);
  const min = hhmmToMin(hhmm);
  const guess = Date.UTC(y, m - 1, d, Math.floor(min / 60), min % 60);
  // Offset of the zone at a given instant, in ms (zone wall clock − UTC).
  const offsetAt = (t: number) => {
    const p = zonedParts(t, tz);
    return Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm) - Math.floor(t / 60_000) * 60_000;
  };
  let t = guess - offsetAt(guess);
  const o2 = offsetAt(t);
  if (guess - o2 !== t) t = guess - o2;
  return t;
}

/** Convert a wall-clock time in one zone to "HH:MM" in ET on that instant. */
export function toEtMinutes(date: string, hhmm: string, tz: string): number {
  if (tz === ET) return hhmmToMin(hhmm);
  const p = zonedParts(zonedToEpoch(date, hhmm, tz), ET);
  return p.hh * 60 + p.mm;
}
