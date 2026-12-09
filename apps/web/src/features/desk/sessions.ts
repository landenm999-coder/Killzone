/**
 * Display-side session math in America/New_York (DST-correct via Intl).
 * The engine owns detection; this only turns "HH:MM" windows into absolute
 * times for clocks, countdowns and chart session boxes.
 */
import type { SessionName, SessionWindow } from '@kz/core';

const ET = 'America/New_York';
const MIN = 60_000;
const DAY = 86_400_000;

const partsFmt = new Intl.DateTimeFormat('en-US', {
  timeZone: ET,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
});

export interface EtParts {
  y: number;
  m: number;
  d: number;
  hh: number;
  mm: number;
  dow: number;
  /** YYYY-MM-DD calendar date in ET. */
  date: string;
}

const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

export function etParts(t: number): EtParts {
  const o: Record<string, string> = {};
  for (const p of partsFmt.formatToParts(t)) o[p.type] = p.value;
  const y = +o.year;
  const m = +o.month;
  const d = +o.day;
  return { y, m, d, hh: +o.hour % 24, mm: +o.minute, dow: DOW[o.weekday] ?? 0, date: `${o.year}-${o.month}-${o.day}` };
}

/** UTC offset of ET at instant t, in minutes (e.g. −300 in winter). */
export function etOffsetMin(t: number): number {
  const p = etParts(t);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.hh, p.mm);
  return Math.round((asUtc - Math.floor(t / MIN) * MIN) / MIN);
}

/** Epoch ms of an ET wall-clock time on the ET calendar date y-m-d. */
export function etToUtc(y: number, m: number, d: number, hh: number, mm: number): number {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  const off1 = etOffsetMin(guess);
  const t = guess - off1 * MIN;
  const off2 = etOffsetMin(t);
  return off1 === off2 ? t : guess - off2 * MIN;
}

const hm = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return { h: h || 0, m: m || 0 };
};

export interface SessionRange {
  name: SessionName;
  label: string;
  killzone: boolean;
  start: number;
  end: number;
}

/** Midnight ET (start of the ET calendar day) containing t. */
export function etMidnight(t: number): number {
  const p = etParts(t);
  return etToUtc(p.y, p.m, p.d, 0, 0);
}

/**
 * Absolute session ranges for the ET calendar day containing `t`, plus the
 * prior evening's windows that cross midnight (Asia 20:00–00:00 belongs to the
 * next trading day, so we include the previous day's Asia too).
 */
export function sessionsForDay(t: number, sessions: SessionWindow[]): SessionRange[] {
  const out: SessionRange[] = [];
  for (const dayShift of [-1, 0, 1]) {
    const p = etParts(t + dayShift * DAY);
    for (const s of sessions) {
      const a = hm(s.start);
      const b = hm(s.end);
      const start = etToUtc(p.y, p.m, p.d, a.h, a.m);
      let end = etToUtc(p.y, p.m, p.d, b.h, b.m);
      if (end <= start) end += DAY;
      out.push({ name: s.name, label: s.label, killzone: s.killzone, start, end });
    }
  }
  return out.sort((x, y) => x.start - y.start);
}

/** Session ranges intersecting [from, to]. */
export function sessionsBetween(from: number, to: number, sessions: SessionWindow[]): SessionRange[] {
  const out: SessionRange[] = [];
  const seen = new Set<string>();
  for (let t = from - DAY; t <= to + DAY; t += DAY) {
    for (const r of sessionsForDay(t, sessions)) {
      const k = `${r.name}:${r.start}`;
      if (seen.has(k) || r.end < from || r.start > to) continue;
      seen.add(k);
      out.push(r);
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

export function currentSession(t: number, sessions: SessionWindow[]): SessionRange | null {
  return sessionsForDay(t, sessions).find((r) => r.start <= t && t < r.end) ?? null;
}

export function nextKillzone(t: number, sessions: SessionWindow[]): SessionRange | null {
  const list = [...sessionsForDay(t, sessions), ...sessionsForDay(t + DAY, sessions)];
  return list.filter((r) => r.killzone && r.start > t).sort((a, b) => a.start - b.start)[0] ?? null;
}

/** CME Globex trading date: the day that ends at 17:00 ET (18:00 ET opens the next date). YYYY-MM-DD. */
export function tradingDate(t: number): string {
  const p = etParts(t);
  if (p.hh >= 18) return etParts(t + DAY / 2 + DAY / 4).date;
  return p.date;
}

/** Calendar date (ET) as the trader writes it in the journal. */
export function etDate(t: number): string {
  return etParts(t).date;
}

/** Weekend / CME daily break (17:00–18:00 ET) / Saturday. */
export function marketClosed(t: number): boolean {
  const p = etParts(t);
  if (p.dow === 6) return true;
  if (p.dow === 0 && p.hh < 18) return true;
  if (p.dow === 5 && p.hh >= 17) return true;
  return p.hh === 17;
}

export const SESSION_SHORT: Record<SessionName, string> = {
  asia: 'Asia',
  london: 'London',
  nyPre: 'Pre',
  nyAM: 'NY AM',
  nyLunch: 'Lunch',
  nyPM: 'NY PM',
};
