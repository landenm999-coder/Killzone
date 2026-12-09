import type { SessionWindow } from '@kz/core';
import { DEFAULT_SESSIONS, sessionAt } from '@kz/engine';
import type { KeyFn } from '@/features/trades/lib/group';
import { zonedToEpoch } from '@/features/trades/lib/time';

export const OUTSIDE = 'Outside sessions';

/** Breakdown key: the ET session (Asia, London, NY AM …) the trade was entered in. */
export function bySession(tz: string, sessions: SessionWindow[] = DEFAULT_SESSIONS): KeyFn {
  return (t) => {
    if (!t.time) return null;
    const s = sessionAt(zonedToEpoch(t.date, t.time, tz), sessions);
    return s ? s.label : OUTSIDE;
  };
}

export function sessionOrder(sessions: SessionWindow[] = DEFAULT_SESSIONS): string[] {
  return [...sessions.map((s) => s.label), OUTSIDE];
}

/** Hour bucket in ET (the market clock), independent of the trader's timezone. */
export function byEtHour(tz: string): KeyFn {
  return (t) => {
    if (!t.time) return null;
    const ms = zonedToEpoch(t.date, t.time, tz);
    const h = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' }).format(ms);
    return String(h % 24);
  };
}
