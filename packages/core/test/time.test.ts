import { describe, expect, it } from 'vitest';
import {
  addDays, dayOfWeek, etDateTimeToEpoch, etMinuteOfDay, etOffsetMs, etParts, etToEpoch, formatEt, isFuturesOpen,
  isProxyOpen, nextTradingDate, prevTradingDate, tradingDateOf, tradingDayBounds, tradingWeekKey, HOUR_MS,
} from '@kz/core';

describe('ET offsets and DST', () => {
  it('EDT is UTC-4 and EST is UTC-5', () => {
    expect(etOffsetMs(Date.UTC(2026, 6, 1, 12))).toBe(-4 * HOUR_MS);
    expect(etOffsetMs(Date.UTC(2026, 11, 1, 12))).toBe(-5 * HOUR_MS);
  });
  it('switches at 2026-11-01 06:00 UTC (02:00 EDT → 01:00 EST)', () => {
    expect(etOffsetMs(Date.UTC(2026, 10, 1, 5, 59))).toBe(-4 * HOUR_MS);
    expect(etOffsetMs(Date.UTC(2026, 10, 1, 6, 0))).toBe(-5 * HOUR_MS);
  });
  it('switches at 2026-03-08 07:00 UTC (02:00 EST → 03:00 EDT)', () => {
    expect(etOffsetMs(Date.UTC(2026, 2, 8, 6, 59))).toBe(-5 * HOUR_MS);
    expect(etOffsetMs(Date.UTC(2026, 2, 8, 7, 0))).toBe(-4 * HOUR_MS);
  });
});

describe('etParts', () => {
  it('splits an EDT instant', () => {
    const p = etParts(Date.UTC(2026, 9, 29, 13, 45)); // 09:45 EDT Thu
    expect(p).toMatchObject({ y: 2026, m: 10, d: 29, hh: 9, mm: 45, dow: 4, tradingDate: '2026-10-29' });
  });
  it('rolls the trading date at 18:00 ET', () => {
    expect(etParts(etDateTimeToEpoch('2026-10-29', '17:59')).tradingDate).toBe('2026-10-29');
    expect(etParts(etDateTimeToEpoch('2026-10-29', '18:00')).tradingDate).toBe('2026-10-30');
  });
  it('Sunday evening belongs to Monday', () => {
    expect(tradingDateOf(etDateTimeToEpoch('2026-11-01', '18:00'))).toBe('2026-11-02');
  });
  it('minute of day', () => {
    expect(etMinuteOfDay(etDateTimeToEpoch('2026-12-01', '09:30'))).toBe(570);
    expect(etMinuteOfDay(etDateTimeToEpoch('2026-07-01', '00:00'))).toBe(0);
  });
});

describe('etToEpoch', () => {
  it('round-trips wall times across the year', () => {
    for (const [d, t] of [['2026-01-15', '09:30'], ['2026-07-04', '23:59'], ['2026-11-02', '00:00'], ['2026-03-09', '18:00']] as const) {
      expect(formatEt(etDateTimeToEpoch(d, t))).toBe(`${d} ${t}`);
    }
  });
  it('ambiguous fall-back 01:30 resolves to the first (EDT) occurrence', () => {
    expect(etToEpoch(2026, 11, 1, 1, 30)).toBe(Date.UTC(2026, 10, 1, 5, 30));
  });
  it('non-existent spring-forward 02:30 lands an hour later', () => {
    expect(formatEt(etToEpoch(2026, 3, 8, 2, 30))).toBe('2026-03-08 03:30');
  });
});

describe('trading calendar', () => {
  it('trading day bounds are 18:00 prev → 17:00, 23h, also across DST', () => {
    const b = tradingDayBounds('2026-10-29');
    expect(formatEt(b.start)).toBe('2026-10-28 18:00');
    expect(formatEt(b.end)).toBe('2026-10-29 17:00');
    expect(b.end - b.start).toBe(23 * HOUR_MS);
    const m = tradingDayBounds('2026-11-02'); // opens Sunday after DST ends
    expect(m.end - m.start).toBe(23 * HOUR_MS);
  });
  it('date helpers', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(dayOfWeek('2026-11-02')).toBe(1);
    expect(nextTradingDate('2026-10-30')).toBe('2026-11-02');
    expect(prevTradingDate('2026-11-02')).toBe('2026-10-30');
    expect(tradingWeekKey('2026-11-06')).toBe('2026-11-02');
    expect(tradingWeekKey('2026-11-02')).toBe('2026-11-02');
  });
  it('futures hours: daily halt and weekend', () => {
    expect(isFuturesOpen(etDateTimeToEpoch('2026-10-29', '16:59'))).toBe(true);
    expect(isFuturesOpen(etDateTimeToEpoch('2026-10-29', '17:30'))).toBe(false);
    expect(isFuturesOpen(etDateTimeToEpoch('2026-10-30', '18:30'))).toBe(false); // Friday evening
    expect(isFuturesOpen(etDateTimeToEpoch('2026-10-31', '12:00'))).toBe(false); // Saturday
    expect(isFuturesOpen(etDateTimeToEpoch('2026-11-01', '18:00'))).toBe(true); // Sunday open
  });
  it('proxy hours 04:00–20:00 weekdays', () => {
    expect(isProxyOpen(etDateTimeToEpoch('2026-10-29', '03:59'))).toBe(false);
    expect(isProxyOpen(etDateTimeToEpoch('2026-10-29', '04:00'))).toBe(true);
    expect(isProxyOpen(etDateTimeToEpoch('2026-10-29', '19:59'))).toBe(true);
    expect(isProxyOpen(etDateTimeToEpoch('2026-10-31', '10:00'))).toBe(false);
  });
});
