import { describe, expect, it } from 'vitest';
import { DEFAULT_ENGINE_CONFIG, backtest, runEngine } from '@kz/engine';
import { loadFixtures } from './helpers';

const fx = loadFixtures();
const input = { bars: { NQ: fx.NQ, ES: fx.ES }, config: DEFAULT_ENGINE_CONFIG };

describe('backtest', () => {
  const r = backtest({ ...input, fees: 4.5, contracts: 2 });
  it('trades are exactly the resolved, triggered setups of the engine run', () => {
    const snap = runEngine(input);
    expect(r.setups).toEqual(snap.setups);
    const resolved = snap.setups.filter((s) => (s.stage === 'won' || s.stage === 'lost') && s.events.some((e) => e.stage === 'triggered'));
    expect(r.trades.map((t) => t.setupId).sort()).toEqual(resolved.map((s) => s.id).sort());
  });
  it('every planted won/lost NQ setup is a trade with the right result', () => {
    for (const p of fx.manifest.plants.filter((x) => x.flaggedByDefault && (x.expected.final === 'won' || x.expected.final === 'lost'))) {
      const t = r.trades.find((x) => x.root === 'NQ' && x.tf === '1m' && x.entry === p.entry && x.stop === p.stop)!;
      expect(t.outcome).toBe(p.expected.final);
      const pts = p.expected.final === 'won' ? Math.abs(p.target1! - p.entry!) : -Math.abs(p.entry! - p.stop);
      expect(t.points).toBeCloseTo(pts);
      expect(t.pnl).toBeCloseTo(pts * 20 * 2 - 9);
      expect(t.r).toBeCloseTo(pts / Math.abs(p.entry! - p.stop), 1);
    }
  });
  it('stats add up', () => {
    const s = r.stats;
    expect(s.trades).toBe(r.trades.length);
    expect(s.wins + s.losses).toBe(s.trades);
    expect(s.netPnl).toBeCloseTo(r.trades.reduce((a, t) => a + t.pnl, 0), 1);
    expect(s.expectancyR).toBe(s.avgR);
    expect(s.setups).toBe(r.setups.length);
    expect(Object.values(s.byStage).reduce((a, b) => a + (b ?? 0), 0)).toBe(r.setups.length);
    for (const g of [s.bySession, s.byLevelKind, s.byScoreBucket, s.byDirection, s.byWeekday, s.byRoot]) {
      expect(Object.values(g).reduce((a, x) => a + x.trades, 0)).toBe(s.trades);
    }
    expect(s.maxDrawdownUsd).toBeGreaterThanOrEqual(0);
  });
  it('micros are priced with their own point value', () => {
    const m = backtest({ ...input, symbols: { NQ: 'MNQ' } });
    const t = m.trades.find((x) => x.root === 'NQ')!;
    expect(t.symbol).toBe('MNQ');
    expect(t.pnl).toBeCloseTo(t.points * 2);
  });
});
