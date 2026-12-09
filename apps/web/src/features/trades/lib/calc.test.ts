import { describe, expect, it } from 'vitest';
import type { Trade } from '@kz/core';
import { calc, withCalc } from './calc';
import { cleanSym, engineRoot, pointValueFor, symbolRoot } from './instruments';
import { dur, fmtPrice, fmtR, money, moneyShort, num, fmtPoints, ticks } from './format';

const T = (p: Partial<Trade>): Trade => ({ id: 'x', date: '2026-12-01', symbol: 'NQ', side: 'Long', qty: 1, entry: 100, exit: 110, mult: 20, mistakes: [], source: 'manual', ...p });

describe('calc (legacy parity)', () => {
  it('long P&L with point value and fees', () => {
    const c = calc(T({ entry: 21450, exit: 21492, qty: 2, mult: 2, fees: 4.2 }));
    expect(c.gross).toBe(168);
    expect(c.pnl).toBeCloseTo(163.8);
  });
  it('short P&L', () => {
    expect(calc(T({ side: 'Short', entry: 21610, exit: 21571, qty: 2, mult: 2 })).pnl).toBe(156);
  });
  it('R uses gross P&L and |entry − stop|', () => {
    const c = calc(T({ entry: 100, exit: 110, stop: 95, fees: 3, mult: 20 }));
    expect(c.risk).toBe(100);
    expect(c.r).toBe(2);
    expect(c.pnl).toBe(197);
  });
  it('no stop or stop 0 gives no R', () => {
    expect(calc(T({ stop: 0 })).r).toBeNull();
    expect(calc(T({})).r).toBeNull();
  });
  it('mult defaults to 1 when missing or 0', () => {
    expect(calc(T({ mult: 0 })).pnl).toBe(10);
  });
  it('hold from entry/exit time, null when exit is earlier', () => {
    expect(calc(T({ time: '09:41', exitTime: '10:05' })).hold).toBe(24);
    expect(calc(T({ time: '15:50', exitTime: '09:31' })).hold).toBeNull();
    expect(calc(T({ time: '09:41' })).hold).toBeNull();
  });
  it('withCalc sorts chronologically by date + time', () => {
    const xs = withCalc([T({ id: 'b', date: '2026-12-02', time: '09:30' }), T({ id: 'a', date: '2026-12-01', time: '10:00' }), T({ id: 'c', date: '2026-12-01', time: '09:59' })]);
    expect(xs.map((x) => x.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('instruments', () => {
  it.each([
    ['MNQZ2026', 'MNQ', 2], ['NQ1!', 'NQ', 20], ['CME_MINI:MESH2027', 'MES', 5], ['ESM6', 'ES', 50], ['M2KZ2026', 'M2K', 5],
    ['CLF2027', 'CL', 1000], ['GCZ2026', 'GC', 100], ['MYMH2026', 'MYM', 0.5], ['NQ', 'NQ', 20], ['mnq1!', 'MNQ', 2],
  ])('%s → %s × %d', (s, root, pv) => {
    expect(symbolRoot(s)).toBe(root);
    expect(pointValueFor(s)).toBe(pv);
    expect(cleanSym(s).mult).toBe(pv);
  });
  it('stocks get point value 1 and no engine root', () => {
    expect(cleanSym('NASDAQ:AAPL')).toEqual({ sym: 'AAPL', mult: 1 });
    expect(engineRoot('AAPL')).toBeNull();
  });
  it('engine roots map micros to parents', () => {
    expect(engineRoot('MNQZ2026')).toBe('NQ');
    expect(engineRoot('MES1!')).toBe('ES');
    expect(engineRoot('YM')).toBeNull();
  });
});

describe('format', () => {
  it('money matches legacy', () => {
    expect(money(1234.5)).toBe('+$1,234.50');
    expect(money(-80)).toBe('−$80.00');
    expect(money(12345.6)).toBe('+$12,346');
    expect(money(0)).toBe('$0.00');
    expect(money(25, false)).toBe('$25.00');
    expect(money(-0.001)).toBe('$0.00');
  });
  it('moneyShort for calendar', () => {
    expect(moneyShort(420.4)).toBe('+$420');
    expect(moneyShort(-1234)).toBe('−$1.2k');
    expect(moneyShort(15400)).toBe('+$15k');
  });
  it('dur', () => {
    expect(dur(45)).toBe('45m');
    expect(dur(65)).toBe('1h 05m');
    expect(dur(null)).toBe('—');
  });
  it('num tolerates $ and commas', () => {
    expect(num('$1,250.50')).toBe(1250.5);
    expect(num('')).toBeNaN();
  });
  it('prices and ticks', () => {
    expect(fmtPrice(21450.5, 'NQ')).toBe('21450.50');
    expect(fmtPrice(5980, 'MES')).toBe('5980.00');
    expect(fmtPrice(182.4)).toBe('182.4');
    expect(ticks(12.25, 'NQ')).toBe(49);
    expect(fmtPoints(-3.5, 'ES')).toBe('3.5 pts · 14t');
    expect(fmtR(1.5)).toBe('+1.50R');
    expect(fmtR(-0.8)).toBe('−0.80R');
  });
});
