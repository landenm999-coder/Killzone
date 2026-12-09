import { describe, expect, it } from 'vitest';
import {
  INSTRUMENTS, atrSeries, ceilToTick, floorToTick, hashId, median, mulberry32, otherRoot, rootOf, roundToTick, trueRange,
} from '@kz/core';

describe('instruments', () => {
  it('specs per SPEC', () => {
    expect(INSTRUMENTS.NQ).toMatchObject({ tick: 0.25, pointValue: 20, proxy: 'QQQ', feed: 'NQ=F', root: 'NQ' });
    expect(INSTRUMENTS.MNQ).toMatchObject({ tick: 0.25, pointValue: 2, root: 'NQ' });
    expect(INSTRUMENTS.ES).toMatchObject({ tick: 0.25, pointValue: 50, proxy: 'SPY', feed: 'ES=F', root: 'ES' });
    expect(INSTRUMENTS.MES).toMatchObject({ pointValue: 5, root: 'ES' });
  });
  it('root lookups', () => {
    expect(rootOf('MNQ')).toBe('NQ');
    expect(rootOf('SPY')).toBe('ES');
    expect(rootOf('XYZ')).toBeNull();
    expect(otherRoot('NQ')).toBe('ES');
  });
});

describe('math', () => {
  it('tick rounding', () => {
    expect(roundToTick(21456.13, 0.25)).toBe(21456.25);
    expect(roundToTick(0.1 + 0.2, 0.01)).toBe(0.3);
    expect(floorToTick(10.24, 0.25)).toBe(10);
    expect(ceilToTick(10.01, 0.25)).toBe(10.25);
    expect(floorToTick(10.25, 0.25)).toBe(10.25);
  });
  it('median', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
    expect(median([])).toBeNaN();
  });
  it('true range uses the previous close', () => {
    const bars = [{ t: 0, o: 10, h: 11, l: 9, c: 10, v: 0 }, { t: 1, o: 14, h: 15, l: 13, c: 14, v: 0 }];
    expect(trueRange(bars, 1)).toBe(5);
  });
  it('ATR: running mean then Wilder smoothing, causal', () => {
    const bars = Array.from({ length: 30 }, (_, i) => ({ t: i, o: 100, h: 102, l: 98, c: 100, v: 0 }));
    const a = atrSeries(bars, 14);
    expect(a[0]).toBe(4);
    expect(a[29]).toBeCloseTo(4);
    const b = atrSeries([...bars, { t: 30, o: 100, h: 120, l: 100, c: 118, v: 0 }], 14);
    expect(b.slice(0, 30)).toEqual(a); // appending a bar never changes earlier values
    expect(b[30]).toBeCloseTo((4 * 13 + 20) / 14);
  });
  it('hash ids are stable and distinct', () => {
    expect(hashId('NQ|short|x|1')).toBe(hashId('NQ|short|x|1'));
    expect(hashId('NQ|short|x|1')).not.toBe(hashId('NQ|short|x|2'));
    expect(hashId('a')).toHaveLength(14);
  });
  it('seeded PRNG is deterministic', () => {
    const a = mulberry32(7);
    const b = mulberry32(7);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
  });
});
