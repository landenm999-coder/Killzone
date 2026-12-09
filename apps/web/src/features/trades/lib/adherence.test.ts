import { describe, expect, it } from 'vitest';
import type { Setup, Trade } from '@kz/core';
import { withCalc } from './calc';
import { adherence, matchTrades } from './adherence';
import { zonedToEpoch, zonedParts, dowOf, addDays, addMonths, daysInMonth } from './time';
import { lastWeekdays, sampleJournal, sampleTrades } from './sample';
import { calc } from './calc';
import { engineRoot } from './instruments';

const ET = 'America/New_York';
const at = (d: string, hm: string) => zonedToEpoch(d, hm, ET);

function setup(id: string, p: Partial<Setup> & { t: number }): Setup {
  const { t, ...rest } = p;
  return {
    id, root: 'NQ', tf: '1m', direction: 'long', stage: 'won', createdAt: t, updatedAt: t + 30 * 60_000,
    sweep: { id: 's', root: 'NQ', tf: '1m', t, level: { id: 'l', root: 'NQ', kind: 'ASIA_L', price: 1, side: 'sell', formedAt: 0, quality: 'replay' }, side: 'sell', extreme: 1, reclaimedAt: t },
    targets: [], session: 'nyAM', smt: null, bias: 'bull', score: 70, scoreBreakdown: [], quality: 'replay', events: [{ t: t + 10 * 60_000, stage: 'triggered', note: '' }],
    rr: 2.5, closedAt: t + 30 * 60_000, ...rest,
  };
}
const trade = (id: string, p: Partial<Trade>): Trade => ({ id, date: '2026-12-01', time: '09:50', symbol: 'MNQZ2026', side: 'Long', qty: 1, entry: 1, exit: 2, mult: 2, mistakes: [], source: 'manual', ...p });

describe('time helpers', () => {
  it('converts ET wall clock with DST', () => {
    expect(new Date(at('2026-07-01', '09:30')).toISOString()).toBe('2026-07-01T13:30:00.000Z');
    expect(new Date(at('2026-12-01', '09:30')).toISOString()).toBe('2026-12-01T14:30:00.000Z');
    expect(zonedParts(at('2026-12-01', '09:30'), 'America/Denver').time).toBe('07:30');
  });
  it('date math', () => {
    expect(dowOf('2026-12-08')).toBe(2);
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(daysInMonth('2028-02')).toBe(29);
  });
});

describe('model adherence', () => {
  const s1 = setup('A', { t: at('2026-12-01', '09:40') }); // triggers 09:50, closes 10:10
  const s2 = setup('B', { t: at('2026-12-01', '10:30'), direction: 'short', stage: 'lost' });
  const s3 = setup('C', { t: at('2026-12-01', '13:45'), stage: 'won', rr: 3 });
  const s4 = setup('D', { t: at('2026-12-01', '14:30'), stage: 'expired', events: [] });
  const setups = [s1, s2, s3, s4];
  const trades = withCalc([
    trade('t1', { time: '09:51' }), // matches A
    trade('t2', { time: '10:36', side: 'Short', exit: 0 }), // matches B
    trade('t3', { time: '11:30' }), // long, no setup → outside
    trade('t4', { symbol: 'AAPL', time: '09:51', mult: 1 }), // not checkable
    trade('t5', { time: '15:00', setupId: 'manual-link' }), // linked explicitly
    trade('t6', { time: '09:52', symbol: 'MES' }), // ES root, no ES setups → outside
  ]);
  it('matches by root, direction and window', () => {
    const m = matchTrades(trades, setups, ET);
    expect(m.get('t1')).toEqual({ setupId: 'A', via: 'matched' });
    expect(m.get('t2')?.setupId).toBe('B');
    expect(m.get('t3')?.setupId).toBeNull();
    expect(m.get('t5')).toEqual({ setupId: 'manual-link', via: 'linked' });
    expect(m.get('t6')?.setupId).toBeNull();
  });
  it('respects the trader timezone', () => {
    // 07:51 Denver = 09:51 ET.
    const m = matchTrades(withCalc([trade('d', { time: '07:51' })]), setups, 'America/Denver');
    expect(m.get('d')?.setupId).toBe('A');
  });
  it('summarises taken vs skipped and in/out performance', () => {
    const a = adherence(trades, setups, ET);
    expect(a.inModel.map((t) => t.id)).toEqual(['t1', 't2', 't5']);
    expect(a.outside.map((t) => t.id)).toEqual(['t6', 't3']);
    expect(a.unchecked.map((t) => t.id)).toEqual(['t4']);
    expect(a.validSetups.map((s) => s.id)).toEqual(['A', 'B', 'C']);
    expect(a.skipped.map((s) => [s.setup.id, s.r])).toEqual([['C', 3]]);
    expect(a.takeRate).toBeCloseTo(2 / 3);
    expect(a.adherenceRate).toBeCloseTo(3 / 5);
    expect(a.skippedR).toBe(3);
    expect(a.inStats.n).toBe(3);
  });
  it('prefers a triggered setup over one that never filled', () => {
    const never = setup('N', { t: at('2026-12-01', '09:45'), stage: 'expired', events: [{ t: at('2026-12-01', '09:51'), stage: 'armed', note: '' }] });
    const m = matchTrades(withCalc([trade('x', { time: '09:51' })]), [never, s1], ET);
    expect(m.get('x')?.setupId).toBe('A');
  });
});

describe('sample trades', () => {
  const ts = sampleTrades({ lastDate: '2026-12-08', tz: ET });
  it('is deterministic, ~40 NQ/ES trades over 20 weekdays', () => {
    expect(sampleTrades({ lastDate: '2026-12-08', tz: ET })).toEqual(ts);
    expect(ts.length).toBeGreaterThanOrEqual(30);
    expect(ts.length).toBeLessThanOrEqual(55);
    expect(ts.every((t) => engineRoot(t.symbol))).toBe(true);
    const days = lastWeekdays('2026-12-08', 20);
    expect(days[0]).toBe('2026-11-11');
    expect(ts.every((t) => t.date >= days[0] && t.date <= '2026-12-08')).toBe(true);
    expect(new Set(ts.map((t) => t.id)).size).toBe(ts.length);
  });
  it('has prices on tick and a positive but realistic edge', () => {
    expect(ts.every((t) => Number.isInteger(t.entry * 4) && Number.isInteger(t.exit * 4))).toBe(true);
    const net = ts.reduce((s, t) => s + calc(t).pnl, 0);
    expect(net).toBeGreaterThan(0);
    expect(ts.some((t) => calc(t).pnl < 0)).toBe(true);
  });
  it('writes times in the trader tz', () => {
    const den = sampleTrades({ lastDate: '2026-12-08', tz: 'America/Denver' });
    expect(den[0].time).not.toBe(ts[0].time);
  });
  it('journal entries land on trade days', () => {
    const j = sampleJournal(ts);
    expect(j.length).toBeGreaterThan(3);
    expect(j.every((d) => ts.some((t) => t.date === d.date))).toBe(true);
  });
});
