/**
 * Session clock. Windows are "HH:MM" ET; a window whose end ≤ start crosses midnight
 * (Asia 20:00–00:00). Futures are closed Fri 17:00 → Sun 18:00, and no session is reported then.
 */
import {
  DAY_MS, MINUTE_MS, addDays, etDate, etDateTimeToEpoch, etMinuteOfDay, isFuturesOpen, parseHHMM,
  type SessionName, type SessionWindow,
} from '@kz/core';

interface ParsedWindow {
  w: SessionWindow;
  start: number;
  end: number;
  crosses: boolean;
}

const parsedCache = new WeakMap<SessionWindow[], ParsedWindow[]>();

function parsed(sessions: SessionWindow[]): ParsedWindow[] {
  let p = parsedCache.get(sessions);
  if (!p) {
    p = sessions.map((w) => {
      const start = parseHHMM(w.start);
      const end = parseHHMM(w.end);
      return { w, start, end, crosses: end <= start };
    });
    parsedCache.set(sessions, p);
  }
  return p;
}

function inWindow(min: number, p: ParsedWindow): boolean {
  return p.crosses ? min >= p.start || min < p.end : min >= p.start && min < p.end;
}

/** The session window containing t (first match in config order), or null. */
export function sessionAt(t: number, sessions: SessionWindow[]): SessionWindow | null {
  if (!isFuturesOpen(t)) return null;
  const min = etMinuteOfDay(t);
  for (const p of parsed(sessions)) if (inWindow(min, p)) return p.w;
  return null;
}

/** Session window by name. */
export function sessionByName(sessions: SessionWindow[], name: SessionName): SessionWindow | undefined {
  return sessions.find((s) => s.name === name);
}

/**
 * Concrete [start, end) instance of a window that contains t, or null if t is outside it.
 * For a window crossing midnight, an instant after midnight belongs to the instance that
 * started the previous evening.
 */
export function sessionInstance(t: number, w: SessionWindow): { start: number; end: number } | null {
  const p = parsed([w])[0] ?? null;
  const min = etMinuteOfDay(t);
  if (!p || !inWindow(min, p)) return null;
  const today = etDate(t);
  const startDate = p.crosses && min < p.end ? addDays(today, -1) : today;
  const endDate = p.crosses ? addDays(startDate, 1) : startDate;
  return { start: etDateTimeToEpoch(startDate, p.start), end: etDateTimeToEpoch(endDate, p.end) };
}

/**
 * The next session start strictly after t while the futures market is open.
 * Scans up to 8 days ahead, which always crosses a weekend.
 */
export function nextSession(t: number, sessions: SessionWindow[]): { session: SessionWindow; startsAt: number } {
  const ps = parsed(sessions);
  let best: { session: SessionWindow; startsAt: number } | null = null;
  const day0 = etDate(t);
  for (let k = 0; k <= 8 && !best; k++) {
    const date = addDays(day0, k);
    for (const p of ps) {
      const s = etDateTimeToEpoch(date, p.start);
      if (s <= t) continue;
      // A session counts only if futures trade at its first minute.
      if (!isFuturesOpen(s) && !isFuturesOpen(s + MINUTE_MS)) continue;
      if (!best || s < best.startsAt) best = { session: p.w, startsAt: s };
    }
  }
  if (!best) {
    // Unreachable with a non-empty config; keep a sane value for empty configs.
    const w = sessions[0];
    return { session: w, startsAt: t + DAY_MS };
  }
  return best;
}
