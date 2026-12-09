import { describe, expect, it } from 'vitest';
import { etClock, etToUtc, isFuturesOpen, isProxyOpen, tradingDate, tradingDayStart } from '../src/time';

describe('ET time helpers', () => {
  it('handles EST and EDT offsets', () => {
    expect(etClock(Date.UTC(2026, 0, 15, 14, 30)).offsetMin).toBe(-300);
    expect(etClock(Date.UTC(2026, 6, 15, 13, 30)).offsetMin).toBe(-240);
    expect(etClock(Date.UTC(2026, 6, 15, 13, 30)).hh).toBe(9);
  });
  it('round-trips wall clock across DST change (2026-03-08)', () => {
    const before = etToUtc(2026, 3, 7, 9, 30);
    const after = etToUtc(2026, 3, 9, 9, 30);
    expect(new Date(before).toISOString()).toBe('2026-03-07T14:30:00.000Z');
    expect(new Date(after).toISOString()).toBe('2026-03-09T13:30:00.000Z');
  });
  it('rolls the trading date at 18:00 ET', () => {
    expect(tradingDate(etToUtc(2026, 12, 3, 17, 59))).toBe('2026-12-03');
    expect(tradingDate(etToUtc(2026, 12, 3, 18, 0))).toBe('2026-12-04');
    expect(tradingDayStart(etToUtc(2026, 12, 4, 9, 30))).toBe(etToUtc(2026, 12, 3, 18, 0));
    expect(tradingDayStart(etToUtc(2026, 12, 3, 19, 0))).toBe(etToUtc(2026, 12, 3, 18, 0));
  });
  it('knows futures and proxy hours', () => {
    expect(isFuturesOpen(etToUtc(2026, 12, 6, 18, 1))).toBe(true); // Sun evening
    expect(isFuturesOpen(etToUtc(2026, 12, 6, 12, 0))).toBe(false); // Sun noon
    expect(isFuturesOpen(etToUtc(2026, 12, 8, 17, 30))).toBe(false); // daily halt
    expect(isFuturesOpen(etToUtc(2026, 12, 11, 17, 0))).toBe(false); // Fri close
    expect(isProxyOpen(etToUtc(2026, 12, 8, 4, 0))).toBe(true);
    expect(isProxyOpen(etToUtc(2026, 12, 8, 20, 0))).toBe(false);
  });
});
