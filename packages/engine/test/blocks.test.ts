/** Unit tests for the pure building blocks: swings, displacement, FVG, structure, sweeps, scoring. */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ENGINE_CONFIG, detectBreaks, detectFvgs, detectSweeps, detectSwings, displacementAt, scoreBucket, scoreSetup,
  resolveConfig,
} from '@kz/engine';
import { MINUTE_MS, atrSeries, type Level } from '@kz/core';
import { bars } from './helpers';

const T0 = Date.UTC(2026, 9, 29, 13, 0);
const cfg = resolveConfig(DEFAULT_ENGINE_CONFIG);
const dcfg = { dispBodyAtr: 1.5, dispBodyRatio: 0.6, dispMaxCandles: 3 };

describe('swings', () => {
  const b = bars(T0, [
    [10, 11, 9, 10], [10, 12, 9, 11], [11, 15, 10, 14], [14, 14, 11, 12], [12, 13, 8, 9], [9, 10, 7, 8], [8, 12, 8, 11],
  ]);
  it('finds fractal pivots and stamps confirmation after the right bars close', () => {
    const s = detectSwings(b, 'NQ', '1m', 2);
    const h = s.find((x) => x.type === 'H')!;
    expect(h).toMatchObject({ t: b[2].t, price: 15, confirmedAt: b[4].t + MINUTE_MS });
    expect(s.some((x) => x.type === 'L' && x.price === 7)).toBe(false); // only 1 right bar: not confirmed yet
  });
  it('does not repaint: a prefix gives a prefix of swings', () => {
    const all = detectSwings(b, 'NQ', '1m', 2);
    for (let n = 1; n <= b.length; n++) {
      const part = detectSwings(b.slice(0, n), 'NQ', '1m', 2);
      expect(all.filter((s) => s.confirmedAt <= b[n - 1].t + MINUTE_MS)).toEqual(part);
    }
  });
  it('flat double top yields one pivot', () => {
    const s = detectSwings(bars(T0, [[1, 2, 0, 1], [1, 3, 0, 1], [1, 5, 0, 1], [1, 5, 0, 1], [1, 3, 0, 1], [1, 2, 0, 1]]), 'NQ', '1m', 2);
    expect(s.filter((x) => x.type === 'H')).toHaveLength(1);
  });
});

describe('displacement', () => {
  const base = bars(T0, Array.from({ length: 15 }, () => [100, 102, 98, 100] as [number, number, number, number])); // ATR 4
  it('a big full-bodied candle is displacement', () => {
    const b = [...base, ...bars(base.at(-1)!.t + MINUTE_MS, [[100, 100.5, 89, 90]])];
    const d = displacementAt(b, atrSeries(b), b.length - 1, 'bear', dcfg)!;
    expect(d.strength).toBeCloseTo(2.5);
    expect(displacementAt(b, atrSeries(b), b.length - 1, 'bull', dcfg)).toBeNull();
  });
  it('a wicky candle is not (body/range < 0.6)', () => {
    const b = [...base, ...bars(base.at(-1)!.t + MINUTE_MS, [[100, 110, 80, 92]])];
    expect(displacementAt(b, atrSeries(b), b.length - 1, 'bear', dcfg)).toBeNull();
  });
  it('a 3-candle run can qualify together', () => {
    const b = [...base, ...bars(base.at(-1)!.t + MINUTE_MS, [[100, 100.5, 97, 97.5], [97.5, 98, 95, 95.5], [95.5, 96, 93, 93.5]])];
    const d = displacementAt(b, atrSeries(b), b.length - 1, 'bear', dcfg)!;
    expect(d.to - d.from).toBe(2);
  });
});

describe('FVG', () => {
  const pre = bars(T0, Array.from({ length: 15 }, () => [100, 101, 99, 100] as [number, number, number, number]));
  const t = pre.at(-1)!.t + MINUTE_MS;
  const b = [...pre, ...bars(t, [
    [100, 101, 99, 100.5], // 1
    [100.5, 110, 100.5, 109.5], // 2 displacement
    [109.5, 112, 104, 111], // 3: low 104 > high 101 → bull gap 101..104
    [111, 111.5, 103.5, 105], // touches, fills (low ≤ 101? no) partial
    [105, 105.5, 100.5, 100.75], // fills (low ≤ 101) and closes below 101 → inverted
  ])];
  const f = detectFvgs(b, atrSeries(b), 'NQ', '1m', 0.25, cfg);
  it('detects a bull gap with CE and lifecycle', () => {
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ dir: 'bull', top: 104, bottom: 101, ce: 102.5, t: t + MINUTE_MS, confirmedAt: t + 3 * MINUTE_MS });
    expect(f[0].touchedAt).toBe(t + 3 * MINUTE_MS);
    expect(f[0].filledAt).toBe(t + 4 * MINUTE_MS);
    expect(f[0].invertedAt).toBe(t + 4 * MINUTE_MS); // now an IFVG (bearish)
  });
  it('ignores gaps below the minimum size', () => {
    const small = [...pre, ...bars(t, [[100, 101, 99, 100.5], [100.5, 102, 100.5, 101.9], [101.9, 102.5, 101.25, 102]])];
    expect(detectFvgs(small, atrSeries(small), 'NQ', '1m', 0.25, cfg)).toHaveLength(0);
  });
});

describe('structure', () => {
  const rows: [number, number, number, number][] = [
    ...Array.from({ length: 14 }, () => [100, 101, 99, 100] as [number, number, number, number]),
    [100, 103, 99.5, 102], [102, 106, 101, 105], [105, 105.5, 102, 103], [103, 104, 101, 102], // swing H 106
    [102, 102.5, 98, 99], [99, 100, 97.5, 98.5], [98.5, 101, 98, 100], [100, 101.5, 99.5, 101], // swing L 97.5
    [101, 112, 100.5, 111.5], // close > 106 with displacement → bull break
    [111.5, 112, 96, 96.5], // close < 97.5 → bear break (MSS: reverses)
  ];
  const b = bars(T0, rows);
  const atr = atrSeries(b);
  const swings = detectSwings(b, 'NQ', '1m', 2);
  const br = detectBreaks(b, atr, swings, 'NQ', '1m', dcfg);
  it('breaks on closes beyond the latest confirmed swing, labelled BOS then MSS', () => {
    expect(br.map((x) => [x.dir, x.kind, x.level])).toEqual([['bull', 'BOS', 106], ['bear', 'MSS', 97.5]]);
    expect(br[0].displacement).toBe(true);
    expect(br[1].displacement).toBe(true);
  });
});

describe('sweeps', () => {
  const lv: Level = { id: 'NQ:LON_H:0', root: 'NQ', kind: 'LON_H', price: 100, side: 'buy', formedAt: T0, validUntil: T0 + 3600_000, quality: 'replay' };
  it('wick through by ≥1 tick and close back = sweep with extreme', () => {
    const b = bars(T0, [[99, 99.5, 98, 99], [99, 103, 98.5, 99.5], [99.5, 104, 99, 101]]);
    const s = detectSweeps(b, [lv], 'NQ', '1m', 0.25, 1);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ side: 'buy', extreme: 103, t: b[1].t, reclaimedAt: b[1].t });
  });
  it('reclaim on the next bar is allowed; extreme spans both', () => {
    const b = bars(T0, [[99, 99.5, 98, 99], [99, 103, 98.5, 101], [101, 103.5, 99, 99.5]]);
    expect(detectSweeps(b, [lv], 'NQ', '1m', 0.25, 1)[0]).toMatchObject({ extreme: 103.5, reclaimedAt: b[2].t });
    expect(detectSweeps(b, [lv], 'NQ', '1m', 0.25, 0)).toHaveLength(0);
  });
  it('touching without a full tick, or closing beyond, is not a sweep', () => {
    expect(detectSweeps(bars(T0, [[99, 100, 98, 99]]), [lv], 'NQ', '1m', 0.25, 1)).toHaveLength(0);
    expect(detectSweeps(bars(T0, [[99, 104, 98, 103], [103, 105, 102, 104]]), [lv], 'NQ', '1m', 0.25, 1)).toHaveLength(0);
  });
  it('a level is swept once and not before it forms', () => {
    const late = { ...lv, formedAt: T0 + 2 * MINUTE_MS };
    const b = bars(T0, [[99, 103, 98, 99], [99, 99.5, 98, 99], [99, 103, 98, 99], [99, 103, 98, 99]]);
    const s = detectSweeps(b, [late], 'NQ', '1m', 0.25, 1);
    expect(s.map((x) => x.t)).toEqual([b[2].t]);
  });
});

describe('scoring', () => {
  const base = { levelKind: 'LON_H' as const, levelLabel: 'London high', sessionLabel: 'NY AM', inKillzone: true, smt: true, bias: 'bear' as const, direction: 'short' as const };
  it('a full textbook short scores near 100 and lists every checklist item', () => {
    const s = scoreSetup({ ...base, dispStrength: 3.5, zoneKind: 'FVG', zoneAtr: 1, rr: 4 }, cfg);
    expect(s.score).toBeGreaterThanOrEqual(95);
    expect(s.breakdown.map((x) => x.key)).toEqual(['level', 'killzone', 'smt', 'bias', 'displacement', 'fvg', 'rr']);
    expect(s.breakdown.every((x) => x.ok)).toBe(true);
  });
  it('missing confluences lower the score', () => {
    const a = scoreSetup({ ...base, dispStrength: 3.5, zoneKind: 'FVG', zoneAtr: 1, rr: 4 }, cfg).score;
    const b = scoreSetup({ ...base, smt: false, bias: 'bull', inKillzone: false, dispStrength: 3.5, zoneKind: 'FVG', zoneAtr: 1, rr: 4 }, cfg).score;
    const swing = scoreSetup({ ...base, levelKind: 'SWING_H', dispStrength: 3.5, zoneKind: 'FVG', zoneAtr: 1, rr: 4 }, cfg).score;
    expect(b).toBeLessThan(a - 40);
    expect(swing).toBeLessThan(a);
    expect(scoreBucket(85)).toBe('80-100');
    expect(scoreBucket(10)).toBe('0-39');
  });
});
