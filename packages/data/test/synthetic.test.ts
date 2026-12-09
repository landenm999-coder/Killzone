import { describe, expect, it } from 'vitest';
import type { QualifiedBar } from '@kz/core';
import { buildSynthetic, computeRatio, median, stitchSynthetic, syntheticPrice, futuresLagMinutes } from '../src/synthetic';
import { MINUTE } from '../src/time';

const T0 = Date.UTC(2026, 11, 4, 14, 0);
const mk = (i: number, c: number, quality: QualifiedBar['quality']): QualifiedBar => ({ t: T0 + i * MINUTE, o: c, h: c * 1.0002, l: c * 0.9998, c, v: 10, quality });

describe('synthetic builder', () => {
  it('median', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNaN();
  });

  // QQQ for 40 minutes, NQ only for the first 30 (10 min delay). Ratio ≈ 41.2 with one outlier.
  const proxy = Array.from({ length: 40 }, (_, i) => mk(i, 512 + i * 0.1, 'realtime'));
  const fut = Array.from({ length: 30 }, (_, i) => mk(i, (512 + i * 0.1) * (i === 7 ? 45 : 41.2), 'delayed'));

  it('rolling median ignores outliers and respects window/asOf', () => {
    const r = computeRatio(fut, proxy)!;
    expect(r.samples).toBe(30);
    expect(r.ratio).toBeCloseTo(41.2, 6);
    expect(r.at).toBe(T0 + 29 * MINUTE);
    expect(computeRatio(fut, proxy, { window: 5, asOf: T0 + 9 * MINUTE })!.samples).toBe(5);
    expect(computeRatio([], proxy)).toBeNull();
  });

  it('only emits synthetic bars after the last real futures bar', () => {
    const { bars, status } = buildSynthetic(fut, proxy);
    expect(bars.length).toBe(10);
    expect(bars[0].t).toBe(T0 + 30 * MINUTE);
    expect(bars.every((b) => b.quality === 'synthetic')).toBe(true);
    expect(bars.every((b) => (b.c * 4) % 1 === 0)).toBe(true); // tick-rounded
    expect(bars[0].c).toBe(syntheticPrice(proxy[30].c, status.ratio!));
    expect(status).toMatchObject({ samples: 30, lastRealT: T0 + 29 * MINUTE, syntheticFrom: T0 + 30 * MINUTE, syntheticCount: 10, lowConfidence: false });
  });

  it('flags low confidence with few samples and returns nothing without overlap', () => {
    const few = buildSynthetic(fut.slice(0, 3), proxy);
    expect(few.status.lowConfidence).toBe(true);
    expect(few.bars.length).toBe(37);
    const none = buildSynthetic(fut, proxy.slice(0, 20).map((b) => ({ ...b, t: b.t - 100 * MINUTE })));
    expect(none.bars).toEqual([]);
    expect(none.status.ratio).toBeNull();
  });

  it('stitches real + synthetic', () => {
    const s = stitchSynthetic(fut, proxy);
    expect(s.bars.length).toBe(40);
    expect(s.bars[29].quality).toBe('delayed');
    expect(s.bars[30].quality).toBe('synthetic');
    expect(futuresLagMinutes(T0 + 29 * MINUTE, T0 + 40 * MINUTE)).toBe(10);
  });
});
