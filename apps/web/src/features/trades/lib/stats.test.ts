import { describe, expect, it } from 'vitest';
import type { Trade } from '@kz/core';
import { withCalc } from './calc';
import { dailyLossStatus, stats, streakLabel } from './stats';
import { byHour, byMistake, bySetup, bySymbol, byWeekday, group, hourGroupLabel, hourOrder, mistakeCost, WEEKDAY_ORDER } from './group';
import { matchesFilter, nextSort, periodRange, sortTrades } from './filters';

let n = 0;
const T = (date: string, pnlPts: number, p: Partial<Trade> = {}): Trade => ({
  id: 'id' + n++, date, symbol: 'NQ', side: 'Long', qty: 1, entry: 100, exit: 100 + pnlPts, mult: 1, mistakes: [], source: 'manual', ...p,
});

describe('stats (legacy parity)', () => {
  const ts = withCalc([
    T('2026-11-02', 100, { time: '09:40', exitTime: '10:00', stop: 50, setupTag: 'A' }),
    T('2026-11-02', -50, { time: '10:30', exitTime: '10:40', stop: 150, mistakes: ['Chased'] }),
    T('2026-11-03', 200, { time: '09:35', setupTag: 'A' }),
    T('2026-11-04', -30, { mistakes: ['Chased', 'Moved stop'] }),
    T('2026-11-04', -20),
    T('2026-11-05', 0),
  ]);
  const s = stats(ts);
  it('counts and rates', () => {
    expect([s.n, s.w, s.l, s.scratch]).toEqual([6, 2, 3, 1]);
    expect(s.net).toBe(200);
    expect(s.wr).toBeCloseTo(0.4);
    expect(s.pf).toBeCloseTo(300 / 100);
    expect(s.aw).toBe(150);
    expect(s.al).toBeCloseTo(-100 / 3);
    expect(s.winLoss).toBeCloseTo(4.5);
    expect(s.exp).toBeCloseTo(200 / 6);
    expect(s.big).toBe(200);
    expect(s.worst).toBe(-50);
  });
  it('drawdown from the trade equity curve starting at 0', () => {
    // equity: 100, 50, 250, 220, 200, 200 → peak 250, dd −50 (from first peak 100 → 50, and 250 → 200)
    expect(s.dd).toBe(-50);
    expect(s.peak).toBe(250);
    expect(s.curve.map((p) => p.v)).toEqual([100, 50, 250, 220, 200, 200]);
  });
  it('streaks ignore scratches', () => {
    expect(s.cur).toBe(-2);
    expect(s.bw).toBe(1);
    expect(s.bl).toBe(2);
    expect(streakLabel(s.cur)).toBe('2L');
  });
  it('avg R, hold, green days', () => {
    expect(s.ar).toBeCloseTo((2 + -1) / 2);
    expect(s.hold).toBe(15);
    expect(s.days.map((d) => d.date)).toEqual(['2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05']);
    expect(s.dwr).toBeCloseTo(2 / 4);
    expect(s.bestDay?.date).toBe('2026-11-03');
    expect(s.worstDay?.pnl).toBe(-50);
  });
  it('profit factor edge cases', () => {
    expect(stats(withCalc([T('2026-11-01', 5)])).pf).toBe(Infinity);
    expect(stats([]).pf).toBe(0);
    expect(stats([]).wr).toBe(0);
  });
  it('drawdown % when a balance is set', () => {
    const x = stats(withCalc([T('2026-11-01', 1000), T('2026-11-02', -550)]), 10000);
    expect(x.ddPct).toBeCloseTo(-550 / 11000);
  });
  it('daily loss status thresholds', () => {
    expect(dailyLossStatus(-200, 500)).toMatchObject({ level: 'ok', remaining: 300 });
    expect(dailyLossStatus(-300, 500)?.level).toBe('warn');
    expect(dailyLossStatus(-600, 500)).toMatchObject({ level: 'hit', used: 1, remaining: 0 });
    expect(dailyLossStatus(100, 500)?.used).toBe(0);
    expect(dailyLossStatus(-100, 0)).toBeNull();
  });

  describe('breakdowns', () => {
    it('by setup with Untagged, sorted by pnl', () => {
      const g = group(ts, bySetup);
      expect(g.map((r) => [r.key, r.n, r.pnl])).toEqual([['A', 2, 300], ['Untagged', 4, -100]]);
      expect(g[0].wr).toBe(1);
      expect(g[0].weight).toBe(1);
    });
    it('mistakes count each tag, worst first', () => {
      const g = mistakeCost(ts);
      expect(g.map((r) => [r.key, r.pnl])).toEqual([['Chased', -80], ['Moved stop', -30]]);
      expect(group(ts, byMistake).length).toBe(2);
    });
    it('weekday ordering Mon..Sun', () => {
      const g = group(ts, byWeekday, { order: WEEKDAY_ORDER });
      expect(g.map((r) => r.key)).toEqual(['Mon', 'Tue', 'Wed', 'Thu']);
    });
    it('hour buckets and legacy labels', () => {
      expect(hourOrder(ts)).toEqual(['9', '10']);
      expect(group(ts, byHour, { order: hourOrder(ts) }).map((r) => r.n)).toEqual([2, 1]);
      expect(hourGroupLabel('9')).toBe('9–10am');
      expect(hourGroupLabel('11')).toBe('11–12pm');
      expect(hourGroupLabel('13')).toBe('1–2pm');
    });
    it('symbols group by contract root', () => {
      const xs = withCalc([T('2026-11-01', 1, { symbol: 'MNQZ2026' }), T('2026-11-01', 1, { symbol: 'MNQ1!' }), T('2026-11-01', 1, { symbol: 'ES' })]);
      expect(group(xs, bySymbol).map((r) => [r.key, r.n])).toEqual([['MNQ', 2], ['ES', 1]]);
    });
  });

  describe('filters & sort', () => {
    it('periods', () => {
      expect(periodRange({ key: '7d' }, '2026-12-08')).toEqual({ from: '2026-12-02', to: '2026-12-08' });
      expect(periodRange({ key: '30d' }, '2026-12-08')).toEqual({ from: '2026-11-09', to: '2026-12-08' });
      expect(periodRange({ key: 'mtd' }, '2026-12-08').from).toBe('2026-12-01');
      expect(periodRange({ key: 'ytd' }, '2026-12-08').from).toBe('2026-01-01');
    });
    it('search matches all words across fields', () => {
      expect(ts.filter((t) => matchesFilter(t, { q: 'nq chased' })).length).toBe(2);
      expect(ts.filter((t) => matchesFilter(t, { result: 'mistake' })).length).toBe(2);
      expect(ts.filter((t) => matchesFilter(t, { result: 'win', setup: 'A' })).length).toBe(2);
      expect(ts.filter((t) => matchesFilter(t, { setup: '__none' })).length).toBe(4);
      expect(ts.filter((t) => matchesFilter(t, { from: '2026-11-03', to: '2026-11-04' })).length).toBe(3);
    });
    it('sort puts empties last both directions', () => {
      const asc = sortTrades(ts, { k: 'r', d: 1 }).map((t) => t.r);
      expect(asc.slice(0, 2)).toEqual([-1, 2]);
      expect(asc[5]).toBeNull();
      const desc = sortTrades(ts, { k: 'r', d: -1 }).map((t) => t.r);
      expect(desc.slice(0, 2)).toEqual([2, -1]);
      expect(nextSort({ k: 'date', d: -1 }, 'pnl')).toEqual({ k: 'pnl', d: -1 });
      expect(nextSort({ k: 'pnl', d: -1 }, 'pnl')).toEqual({ k: 'pnl', d: 1 });
      expect(nextSort({ k: 'pnl', d: -1 }, 'symbol')).toEqual({ k: 'symbol', d: 1 });
    });
  });
});
