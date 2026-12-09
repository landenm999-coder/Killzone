import { describe, expect, it } from 'vitest';
import { DEFAULT_ENGINE_CONFIG, biasAt, drawOnLiquidity, runEngine, smtForSweep, type SweepEx } from '@kz/engine';
import { MINUTE_MS, tradingDayBounds, type Level, type QualifiedBar } from '@kz/core';
import { et, loadFixtures } from './helpers';

const fx = loadFixtures();
const hiLo = (bs: QualifiedBar[], from: number, to: number) => {
  const w = bs.filter((b) => b.t >= from && b.t < to);
  return { h: Math.max(...w.map((b) => b.h)), l: Math.min(...w.map((b) => b.l)) };
};

describe('levels (on fixtures)', () => {
  const asOf = et('2026-11-03', '09:30');
  const snap = runEngine({ bars: { NQ: fx.NQ, ES: fx.ES }, config: DEFAULT_ENGINE_CONFIG, asOf });
  const nq = (k: string) => snap.levels.filter((l) => l.root === 'NQ' && l.kind === k);

  it('PDH/PDL = prior trading day range, valid through the next day', () => {
    const prev = tradingDayBounds('2026-11-02');
    const { h, l } = hiLo(fx.NQ, prev.start, prev.end);
    const [pdh] = nq('PDH');
    expect(pdh).toMatchObject({ price: h, side: 'buy', formedAt: prev.end, validUntil: tradingDayBounds('2026-11-03').end });
    expect(nq('PDL')[0].price).toBe(l);
  });
  it('Asia and London highs/lows from their ET windows, formed at session end', () => {
    const lon = hiLo(fx.NQ, et('2026-11-03', '02:00'), et('2026-11-03', '05:00'));
    expect(nq('LON_H')[0]).toMatchObject({ price: lon.h, formedAt: et('2026-11-03', '05:00'), label: 'London high' });
    expect(nq('LON_L')[0].price).toBe(lon.l);
    const asia = hiLo(fx.NQ, et('2026-11-02', '20:00'), et('2026-11-03', '00:00'));
    expect(nq('ASIA_H')[0]).toMatchObject({ price: asia.h, formedAt: et('2026-11-03', '00:00') });
  });
  it('PWH/PWL = prior trading week (Mon–Fri, after the DST change)', () => {
    const wk = hiLo(fx.NQ, tradingDayBounds('2026-10-28').start, tradingDayBounds('2026-10-30').end);
    expect(nq('PWH')[0]).toMatchObject({ price: wk.h, formedAt: tradingDayBounds('2026-10-30').end });
    expect(nq('PWL')[0].price).toBe(wk.l);
  });
  it('midnight and NY open reference prices', () => {
    const mid = fx.NQ.find((b) => b.t === et('2026-11-03', '00:00'))!;
    expect(nq('MIDNIGHT_OPEN')[0]).toMatchObject({ price: mid.o, side: 'none' });
    expect(nq('NY_OPEN')).toHaveLength(0); // the 09:30 bar has not closed at asOf 09:30
    const later = runEngine({ bars: { NQ: fx.NQ, ES: fx.ES }, config: DEFAULT_ENGINE_CONFIG, asOf: asOf + MINUTE_MS });
    const ny = fx.NQ.find((b) => b.t === asOf)!;
    expect(later.levels.find((l) => l.root === 'NQ' && l.kind === 'NY_OPEN')).toMatchObject({ price: ny.o, formedAt: asOf });
  });
  it('the developing session is not a level yet (no repainting)', () => {
    const early = runEngine({ bars: { NQ: fx.NQ, ES: fx.ES }, config: DEFAULT_ENGINE_CONFIG, asOf: et('2026-11-03', '04:00') });
    expect(early.levels.some((l) => l.root === 'NQ' && l.kind === 'LON_H' && l.formedAt === et('2026-11-03', '05:00'))).toBe(false);
  });
  it('sweptAt = first 1m bar trading ≥1 tick through', () => {
    for (const l of snap.levels.filter((x) => x.sweptAt !== undefined && x.root === 'NQ')) {
      const first = fx.NQ.find((b) => b.t >= l.formedAt && (l.side === 'buy' ? b.h >= l.price + 0.25 : b.l <= l.price - 0.25))!;
      expect(l.sweptAt).toBe(first.t);
    }
  });
  it('equal highs/lows carry both touches within tolerance', () => {
    const all = runEngine({ bars: { NQ: fx.NQ, ES: fx.ES }, config: { ...DEFAULT_ENGINE_CONFIG, snapshotLookbackMin: 100000 } });
    const eqs = all.levels.filter((l) => l.kind === 'EQH' || l.kind === 'EQL');
    for (const l of eqs) expect(l.touches).toHaveLength(2);
    expect(eqs.every((l) => l.tf === '5m')).toBe(true);
  });
  it('levels are deterministic ids `${root}:${kind}:${formedAt}`', () => {
    for (const l of snap.levels) expect(l.id).toBe(`${l.root}:${l.kind}:${l.formedAt}`);
  });
});

describe('SMT divergence', () => {
  const lv = (root: 'NQ' | 'ES', price: number, sweptAt?: number): Level =>
    ({ id: `${root}:LON_H:0`, root, kind: 'LON_H', price, side: 'buy', formedAt: 0, quality: 'replay', sweptAt });
  const T = Date.UTC(2026, 10, 3, 15, 0);
  const sweep = { id: 's', root: 'NQ', tf: '1m', t: T, level: lv('NQ', 21500), side: 'buy', extreme: 21505, reclaimedAt: T, idx: 0, reclaimIdx: 0 } as SweepEx;
  const esBars = (high: number) => Array.from({ length: 12 }, (_, i) => ({ t: T - 10 * MINUTE_MS + i * MINUTE_MS, o: 5970, h: i === 9 ? high : 5971, l: 5969, c: 5970, v: 1, quality: 'replay' as const }));
  it('bearish SMT when ES fails to take its matching level', () => {
    const d = smtForSweep(sweep, T + MINUTE_MS, { root: 'ES', bars1m: esBars(5974), levels: [lv('ES', 5975)], tick: 0.25 }, 10)!;
    expect(d).toMatchObject({ dir: 'bear', leader: 'NQ', laggard: 'ES' });
  });
  it('no SMT when ES also takes it, or took it long before', () => {
    expect(smtForSweep(sweep, T + MINUTE_MS, { root: 'ES', bars1m: esBars(5976), levels: [lv('ES', 5975)], tick: 0.25 }, 10)).toBeNull();
    expect(smtForSweep(sweep, T + MINUTE_MS, { root: 'ES', bars1m: esBars(5974), levels: [lv('ES', 5975, T - 3600_000)], tick: 0.25 }, 10)).toBeNull();
  });
  it('planted P4 is flagged with SMT in the snapshot list', () => {
    const p4 = fx.manifest.plants.find((p) => p.smt)!;
    const s = runEngine({ bars: { NQ: fx.NQ, ES: fx.ES }, config: DEFAULT_ENGINE_CONFIG, asOf: p4.sweepT + 10 * MINUTE_MS });
    expect(s.smt.some((d) => d.leader === 'NQ' && d.laggard === 'ES' && d.dir === 'bear' && d.t === p4.sweepT)).toBe(true);
  });
});

describe('HTF bias', () => {
  const L = (kind: Level['kind'], price: number, side: Level['side']): Level => ({ id: kind, root: 'NQ', kind, price, side, formedAt: 0, quality: 'replay' });
  it('draw on liquidity = nearer untaken day/week level', () => {
    expect(drawOnLiquidity([L('PDH', 110, 'buy'), L('PDL', 80, 'sell')], 1, 100)).toBe(1);
    expect(drawOnLiquidity([L('PDH', 130, 'buy'), L('PDL', 95, 'sell')], 1, 100)).toBe(-1);
    expect(drawOnLiquidity([{ ...L('PDH', 110, 'buy'), sweptAt: 0 }, L('PDL', 95, 'sell')], MINUTE_MS, 100)).toBe(-1);
  });
  it('votes 1h + 4h structure + draw', () => {
    const tr = (d: 'bull' | 'bear') => ({ tf: '1h' as const, closes: [0], dirs: [d] });
    expect(biasAt([tr('bull'), tr('bull')], [], 10, 100)).toBe('bull');
    expect(biasAt([tr('bull'), tr('bear')], [], 10, 100)).toBe('neutral');
    expect(biasAt([tr('bull'), tr('bear')], [L('PDL', 99, 'sell')], 10, 100)).toBe('bear');
  });
  it('snapshot reports a bias per root', () => {
    const s = runEngine({ bars: { NQ: fx.NQ, ES: fx.ES }, config: DEFAULT_ENGINE_CONFIG });
    expect(Object.keys(s.bias).sort()).toEqual(['ES', 'NQ']);
  });
});
