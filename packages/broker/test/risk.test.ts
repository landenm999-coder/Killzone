import { describe, expect, it } from 'vitest';
import type { Account, RiskRules, Trade } from '@kz/core';
import { computeRiskStatus, peakConcurrent, preTradeCheck, tradesForAccount } from '../src/risk';
import { getPreset, rulesFromPreset, RISK_PRESETS } from '../src/presets';
import { tradingDate, zonedToEpoch } from '../src/time';

/** Tue 2026-12-08 14:00 ET (EST, UTC−5). */
const NOW = Date.UTC(2026, 11, 8, 19, 0);
const at = (date: string, hhmm: string) => zonedToEpoch(date, hhmm, 'America/New_York');

let seq = 0;
/** A trade that makes `pnl` dollars on 1 NQ (20 $/pt), no fees. */
function tr(date: string, pnl: number, o: Partial<Trade> = {}): Trade {
  const pts = pnl / 20 / (o.qty ?? 1);
  return {
    id: `t${++seq}`,
    date,
    time: '10:00',
    exitTime: '10:30',
    symbol: 'NQ',
    side: 'Long',
    qty: 1,
    entry: 20000,
    exit: 20000 + pts,
    mult: 20,
    mistakes: [],
    source: 'manual',
    ...o,
  };
}

function acct(rules: Partial<RiskRules>, start = 50_000): Account {
  return { id: 'a1', name: 'Test', kind: 'evaluation', broker: 'none', startBalance: start, rules: { preset: 'custom', drawdownMode: 'none', ...rules } };
}

describe('time', () => {
  it('rolls the trading date at 18:00 ET and over weekends', () => {
    expect(tradingDate(at('2026-12-08', '17:59'))).toBe('2026-12-08');
    expect(tradingDate(at('2026-12-08', '18:00'))).toBe('2026-12-09');
    expect(tradingDate(at('2026-12-11', '18:30'))).toBe('2026-12-14'); // Fri evening → Mon
    expect(tradingDate(at('2026-12-13', '18:05'))).toBe('2026-12-14'); // Sun open → Mon
    expect(tradingDate(at('2026-12-12', '12:00'))).toBe('2026-12-14'); // Sat → Mon
  });
  it('converts wall clock to epoch across DST', () => {
    // 2026-03-08: US DST starts. 09:30 ET is 13:30 UTC after, 14:30 UTC before.
    expect(at('2026-03-06', '09:30')).toBe(Date.UTC(2026, 2, 6, 14, 30));
    expect(at('2026-03-09', '09:30')).toBe(Date.UTC(2026, 2, 9, 13, 30));
    expect(zonedToEpoch('2026-07-01', '07:30', 'America/Denver')).toBe(Date.UTC(2026, 6, 1, 13, 30));
  });
});

describe('basics', () => {
  it('no trades → start balance, ok', () => {
    const r = computeRiskStatus(acct({ dailyLossLimit: 1000 }), [], NOW);
    expect(r.balance).toBe(50_000);
    expect(r.dayPnl).toBe(0);
    expect(r.dailyLossRemaining).toBe(1000);
    expect(r.state).toBe('ok');
    expect(r.tradingDate).toBe('2026-12-08');
  });
  it('sums net P&L including fees and shorts', () => {
    const r = computeRiskStatus(acct({}), [tr('2026-12-08', 400, { fees: 4.5 }), tr('2026-12-08', 0, { side: 'Short', entry: 20010, exit: 20000 })], NOW);
    expect(r.balance).toBe(50_000 + 395.5 + 200);
    expect(r.dayPnl).toBe(595.5);
    expect(r.tradesToday).toBe(2);
  });
  it('filters trades by account; unassigned go to the default', () => {
    const ts = [tr('2026-12-08', 100, { accountId: 'a1' }), tr('2026-12-08', 100, { accountId: 'b' }), tr('2026-12-08', 100)];
    expect(tradesForAccount(ts, { id: 'a1' }, 'paper')).toHaveLength(1);
    expect(tradesForAccount(ts, { id: 'a1' }, 'a1')).toHaveLength(2);
  });
});

describe('daily loss limit', () => {
  const a = acct({ dailyLossLimit: 1000 });
  it('warns at 75% used', () => {
    const r = computeRiskStatus(a, [tr('2026-12-08', -800)], NOW);
    expect(r.dailyLossRemaining).toBe(200);
    expect(r.dailyLossUsed).toBeCloseTo(0.8);
    expect(r.state).toBe('warn');
    expect(r.breaches[0]).toMatchObject({ rule: 'dailyLossLimit', severity: 'warn' });
  });
  it('breaches at the limit', () => {
    const r = computeRiskStatus(a, [tr('2026-12-08', -1000)], NOW);
    expect(r.dailyLossRemaining).toBe(0);
    expect(r.state).toBe('breach');
  });
  it('breaches if the worst point of the day hit the limit even after recovering', () => {
    const r = computeRiskStatus(a, [tr('2026-12-08', -1100, { exitTime: '09:45' }), tr('2026-12-08', 600, { exitTime: '10:40' })], NOW);
    expect(r.dayPnl).toBe(-500);
    expect(r.breaches.some((b) => b.rule === 'dailyLossLimit' && b.severity === 'breach')).toBe(true);
  });
  it('counts unrealized P&L', () => {
    const r = computeRiskStatus(a, [tr('2026-12-08', -600)], NOW, { unrealizedPnl: -450 });
    expect(r.dayPnl).toBe(-1050);
    expect(r.state).toBe('breach');
  });
  it('a past day hitting the limit does not breach today', () => {
    const r = computeRiskStatus(a, [tr('2026-12-07', -1200)], NOW);
    expect(r.days[0].dailyLossHit).toBe(true);
    expect(r.dayPnl).toBe(0);
    expect(r.breaches.find((b) => b.rule === 'dailyLossLimit')).toBeUndefined();
  });
});

describe('static drawdown', () => {
  const a = acct({ maxDrawdown: 2000, drawdownMode: 'static' });
  it('floor never moves with profit', () => {
    const r = computeRiskStatus(a, [tr('2026-12-03', 3000), tr('2026-12-04', 1000)], NOW);
    expect(r.drawdownFloor).toBe(48_000);
    expect(r.drawdownRemaining).toBe(6000);
    expect(r.floorLocked).toBe(false);
  });
  it('fails at the floor', () => {
    const r = computeRiskStatus(a, [tr('2026-12-07', -2000)], NOW);
    expect(r.state).toBe('failed');
    expect(r.failedAt?.date).toBe('2026-12-07');
  });
});

describe('trailing end-of-day drawdown', () => {
  const a = acct({ maxDrawdown: 2000, drawdownMode: 'trailing-eod', drawdownLockAt: 2000 });
  it('floor trails closed-day balances only', () => {
    const r = computeRiskStatus(a, [tr('2026-12-04', 1000), tr('2026-12-08', 500)], NOW);
    expect(r.peakBalance).toBe(51_000); // today's +500 not yet counted
    expect(r.drawdownFloor).toBe(49_000);
    expect(r.drawdownRemaining).toBe(2500);
    expect(r.days.map((d) => d.floor)).toEqual([48_000, 49_000]);
  });
  it('floor does not fall after a losing day', () => {
    const r = computeRiskStatus(a, [tr('2026-12-03', 1000), tr('2026-12-04', -700)], NOW);
    expect(r.drawdownFloor).toBe(49_000);
    expect(r.drawdownRemaining).toBe(1300);
  });
  it('an intraday give-back on the peak day does not raise the floor beyond the close', () => {
    const r = computeRiskStatus(a, [tr('2026-12-04', 1500, { exitTime: '10:00' }), tr('2026-12-04', -1000, { exitTime: '11:00' })], NOW);
    expect(r.peakBalance).toBe(50_500);
    expect(r.drawdownFloor).toBe(48_500);
  });
  it('locks at the starting balance once the high-water reaches start + lockAt', () => {
    const r = computeRiskStatus(a, [tr('2026-12-02', 1500), tr('2026-12-03', 1500), tr('2026-12-04', 1500)], NOW);
    expect(r.peakBalance).toBe(54_500);
    expect(r.drawdownFloor).toBe(50_000);
    expect(r.floorLocked).toBe(true);
    expect(r.drawdownRemaining).toBe(4500);
  });
  it('detects an intraday breach against the floor in force that day', () => {
    const r = computeRiskStatus(a, [tr('2026-12-04', 1000), tr('2026-12-07', -2000)], NOW);
    expect(r.failedAt).toMatchObject({ date: '2026-12-07', rule: 'maxDrawdown' });
    expect(r.state).toBe('failed');
  });
  it('a failed account stays failed after recovering', () => {
    const r = computeRiskStatus(a, [tr('2026-12-04', -2100), tr('2026-12-07', 3000)], NOW);
    expect(r.balance).toBe(50_900);
    expect(r.state).toBe('failed');
    expect(r.passed).toBe(false);
  });
  it('warns when 75% of the drawdown is used', () => {
    const r = computeRiskStatus(a, [tr('2026-12-07', -1600)], NOW);
    expect(r.drawdownRemaining).toBe(400);
    expect(r.state).toBe('warn');
  });
  it('touching the floor exactly is a breach', () => {
    const r = computeRiskStatus(a, [tr('2026-12-08', -2000)], NOW);
    expect(r.state).toBe('failed');
  });
});

describe('trailing intraday drawdown (Apex-style)', () => {
  const a = acct({ maxDrawdown: 2500, drawdownMode: 'trailing-intraday', drawdownLockAt: 2600 });
  it('trails the intraday realized peak', () => {
    const r = computeRiskStatus(a, [tr('2026-12-08', 1500, { exitTime: '09:40' }), tr('2026-12-08', -1000, { exitTime: '10:10' })], NOW);
    expect(r.peakBalance).toBe(51_500);
    expect(r.drawdownFloor).toBe(49_000);
    expect(r.drawdownRemaining).toBe(1500);
  });
  it('open profit raises the peak', () => {
    const r = computeRiskStatus(a, [tr('2026-12-08', 500)], NOW, { unrealizedPnl: 700 });
    expect(r.equity).toBe(51_200);
    expect(r.peakBalance).toBe(51_200);
    expect(r.drawdownFloor).toBe(48_700);
  });
  it('locks at start + 100', () => {
    const r = computeRiskStatus(a, [tr('2026-12-07', 3000), tr('2026-12-08', 1000)], NOW);
    expect(r.drawdownFloor).toBe(50_100);
    expect(r.floorLocked).toBe(true);
  });
  it('breach after give-back from the peak within a day', () => {
    const r = computeRiskStatus(a, [tr('2026-12-08', 2000, { exitTime: '09:40' }), tr('2026-12-08', -2500, { exitTime: '10:20' })], NOW);
    expect(r.failedAt?.rule).toBe('maxDrawdown');
  });
  it('open loss through the floor fails the account', () => {
    const r = computeRiskStatus(a, [tr('2026-12-08', -2000)], NOW, { unrealizedPnl: -600 });
    expect(r.state).toBe('failed');
  });
});

describe('profit target and consistency', () => {
  const a = acct({ profitTarget: 3000, consistencyPct: 50 });
  it('tracks progress', () => {
    const r = computeRiskStatus(a, [tr('2026-12-04', 600), tr('2026-12-07', 600)], NOW);
    expect(r.profitToTarget).toBe(1800);
    expect(r.profitProgress).toBeCloseTo(0.4);
    expect(r.consistencyOk).toBe(true);
    expect(r.passed).toBe(false);
  });
  it('passes when target reached and consistent', () => {
    const r = computeRiskStatus(a, [tr('2026-12-03', 1200), tr('2026-12-04', 1000), tr('2026-12-07', 900)], NOW);
    expect(r.profitToTarget).toBe(0);
    expect(r.consistencyActual).toBeCloseTo(38.71, 1);
    expect(r.passed).toBe(true);
    expect(r.state).toBe('passed');
  });
  it('target reached but best day too large → not passed, says how much more is needed', () => {
    const r = computeRiskStatus(a, [tr('2026-12-04', 2500), tr('2026-12-07', 600)], NOW);
    expect(r.consistencyOk).toBe(false);
    expect(r.consistencyActual).toBeCloseTo(80.65, 1);
    expect(r.consistencyNeed).toBe(1900); // 2500 / 0.5 − 3100
    expect(r.passed).toBe(false);
    expect(r.state).toBe('warn');
  });
  it('consistency is undefined with no profit', () => {
    const r = computeRiskStatus(a, [tr('2026-12-04', -300)], NOW);
    expect(r.consistencyOk).toBeUndefined();
  });
  it('losing days reduce total profit used by the rule', () => {
    const r = computeRiskStatus(a, [tr('2026-12-03', 1000), tr('2026-12-04', -500), tr('2026-12-07', 700)], NOW);
    // total 1200, best 1000 → 83%
    expect(r.consistencyOk).toBe(false);
  });
});

describe('max contracts', () => {
  const a = acct({ maxContracts: 5 });
  it('counts overlapping trades and micros as tenths', () => {
    expect(
      peakConcurrent([
        { symbol: 'NQ', qty: 3, entryEt: 600, exitEt: 620 },
        { symbol: 'NQ', qty: 2, entryEt: 610, exitEt: 630 },
        { symbol: 'MNQ', qty: 10, entryEt: 615, exitEt: 616 },
      ]),
    ).toBe(6);
  });
  it('sequential trades are not concurrent (exit and entry the same minute)', () => {
    expect(
      peakConcurrent([
        { symbol: 'NQ', qty: 5, entryEt: 600, exitEt: 610 },
        { symbol: 'NQ', qty: 5, entryEt: 610, exitEt: 620 },
      ]),
    ).toBe(5);
  });
  it('breach today, warn for a past day', () => {
    const today = computeRiskStatus(a, [tr('2026-12-08', 100, { qty: 6 })], NOW);
    expect(today.breaches.find((b) => b.rule === 'maxContracts')?.severity).toBe('breach');
    const past = computeRiskStatus(a, [tr('2026-12-07', 100, { qty: 6 })], NOW);
    expect(past.breaches.find((b) => b.rule === 'maxContracts')?.severity).toBe('warn');
  });
  it('includes open positions', () => {
    const r = computeRiskStatus(a, [], NOW, { openPositions: [{ symbol: 'MNQ', qty: 60 }] });
    expect(r.maxContractsToday).toBe(6);
    expect(r.state).toBe('breach');
  });
});

describe('flat by', () => {
  const a = acct({ flatBy: '16:10' });
  it('warns in the last 15 minutes', () => {
    const r = computeRiskStatus(a, [], at('2026-12-08', '16:00'));
    expect(r.flatByMinutesLeft).toBe(10);
    expect(r.breaches[0]).toMatchObject({ rule: 'flatBy', severity: 'warn' });
  });
  it('breach when still in a position after flat-by', () => {
    const r = computeRiskStatus(a, [], at('2026-12-08', '16:12'), { openPositions: [{ symbol: 'NQ', qty: 1 }] });
    expect(r.state).toBe('breach');
  });
  it('flat after the time is fine', () => {
    const r = computeRiskStatus(a, [], at('2026-12-08', '16:12'));
    expect(r.state).toBe('ok');
  });
  it('a trade closed after flat-by today is a breach; evening session trades are not late', () => {
    const late = computeRiskStatus(a, [tr('2026-12-08', 100, { time: '16:00', exitTime: '16:15' })], NOW);
    expect(late.state).toBe('breach');
    const evening = computeRiskStatus(a, [tr('2026-12-08', 100, { time: '20:00', exitTime: '20:30' })], NOW);
    expect(evening.breaches.find((b) => b.rule === 'flatBy')).toBeUndefined();
  });
  it('converts journal times from the trader timezone', () => {
    // 14:15 Denver = 16:15 ET → late.
    const r = computeRiskStatus(a, [tr('2026-12-08', 100, { time: '13:50', exitTime: '14:15' })], NOW, { timezone: 'America/Denver' });
    expect(r.breaches.some((b) => b.rule === 'flatBy' && b.severity === 'breach')).toBe(true);
  });
  it('no flat-by countdown on weekends', () => {
    const r = computeRiskStatus(a, [], at('2026-12-12', '16:00'));
    expect(r.flatByMinutesLeft).toBeUndefined();
  });
});

describe('presets', () => {
  it('every preset has coherent numbers', () => {
    for (const p of RISK_PRESETS) {
      expect(p.rules.preset).toBe(p.id);
      if (p.rules.drawdownMode !== 'none') expect(p.rules.maxDrawdown).toBeGreaterThan(0);
      if (p.rules.drawdownLockAt !== undefined) expect(p.rules.drawdownLockAt).toBeGreaterThanOrEqual(p.rules.maxDrawdown ?? 0);
      if (p.rules.dailyLossLimit !== undefined) expect(p.rules.dailyLossLimit).toBeLessThan(p.rules.maxDrawdown ?? Infinity);
    }
  });
  it('rulesFromPreset returns a copy', () => {
    const r = rulesFromPreset('topstep-50k');
    r.maxDrawdown = 1;
    expect(getPreset('topstep-50k')!.rules.maxDrawdown).toBe(2000);
  });
  it('Topstep 50K end to end: +3k over three days passes', () => {
    const p = getPreset('topstep-50k')!;
    const a: Account = { id: 'x', name: p.label, kind: p.kind, broker: 'none', startBalance: p.startBalance, rules: { ...p.rules } };
    const r = computeRiskStatus(a, [tr('2026-12-03', 1100), tr('2026-12-04', 1000), tr('2026-12-07', 1000)], NOW);
    expect(r.drawdownFloor).toBe(50_000); // high-water 53,100 ≥ 52,000 → locked at start
    expect(r.state).toBe('passed');
  });
});

describe('preTradeCheck', () => {
  it('blocks after a daily loss breach and over max size', () => {
    const a = acct({ dailyLossLimit: 500, maxContracts: 2 });
    const r = computeRiskStatus(a, [tr('2026-12-08', -500)], NOW, { openPositions: [{ symbol: 'NQ', qty: 1 }] });
    const reasons = preTradeCheck(r, a.rules, { symbol: 'NQ', qty: 2 });
    expect(reasons).toHaveLength(2);
  });
  it('allows a normal order', () => {
    const a = acct({ dailyLossLimit: 500, maxContracts: 2 });
    const r = computeRiskStatus(a, [], NOW);
    expect(preTradeCheck(r, a.rules, { symbol: 'MNQ', qty: 10 })).toEqual([]);
  });
});
