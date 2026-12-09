import { describe, expect, it } from 'vitest';
import { bucketEnd, bucketStart, completeOnly, resample } from '@kz/engine';
import { MINUTE_MS, formatEt, type QualifiedBar } from '@kz/core';
import { et, flat } from './helpers';

describe('resample', () => {
  const day = flat(et('2026-10-28', '18:00'), 23 * 60, 100); // a full trading day of 1m bars
  day.forEach((b, i) => { b.h = 100 + i; b.v = 1; });

  it('5m buckets are clock-aligned and aggregate OHLCV', () => {
    const b5 = resample(day.slice(0, 12), '5m');
    expect(b5).toHaveLength(3);
    expect(b5[0]).toMatchObject({ t: day[0].t, o: 100, h: 104, c: 100, v: 5 });
    expect(b5[2].v).toBe(2);
  });
  it('1h, 4h anchored at 18:00 ET, 1d per trading date', () => {
    expect(resample(day, '1h')).toHaveLength(23);
    const h4 = resample(day, '4h');
    expect(h4.map((b) => formatEt(b.t).slice(11))).toEqual(['18:00', '22:00', '02:00', '06:00', '10:00', '14:00']);
    expect(h4[5].v).toBe(180); // 14:00–17:00 is cut at the close
    const d1 = resample(day, '1d');
    expect(d1).toHaveLength(1);
    expect(d1[0]).toMatchObject({ t: et('2026-10-28', '18:00'), h: 100 + 23 * 60 - 1, v: 23 * 60 });
  });
  it('bucket helpers', () => {
    const t = et('2026-10-29', '09:47');
    expect(formatEt(bucketStart(t, '15m'))).toBe('2026-10-29 09:45');
    expect(formatEt(bucketStart(t, '4h'))).toBe('2026-10-29 06:00');
    expect(formatEt(bucketStart(t, '1d'))).toBe('2026-10-28 18:00');
    expect(formatEt(bucketEnd(bucketStart(t, '1d'), '1d'))).toBe('2026-10-29 17:00');
  });
  it('worst quality wins and completeOnly drops the forming bucket', () => {
    const bs: QualifiedBar[] = flat(et('2026-10-29', '10:00'), 7, 50);
    bs[3].quality = 'synthetic';
    const r = resample(bs, '5m');
    expect(r[0].quality).toBe('synthetic');
    expect(r[1].quality).toBe('replay');
    const asOf = bs[6].t + MINUTE_MS;
    expect(completeOnly(r, '5m', asOf)).toHaveLength(1);
    expect(completeOnly(r, '5m', et('2026-10-29', '10:10'))).toHaveLength(2);
  });
});
