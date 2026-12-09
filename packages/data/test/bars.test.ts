import { describe, expect, it } from 'vitest';
import type { QualifiedBar } from '@kz/core';
import { alignBars, mergeBars, resampleBars, roundToTick, sliceRange, stitch, worstQuality } from '../src/bars';
import { etToUtc, MINUTE } from '../src/time';

const bar = (t: number, c: number, quality: QualifiedBar['quality'] = 'delayed'): QualifiedBar => ({ t, o: c, h: c + 1, l: c - 1, c, v: 1, quality });

describe('bar utils', () => {
  it('merges by quality, later list wins ties', () => {
    const a = [bar(0, 1, 'synthetic'), bar(60_000, 2, 'synthetic')];
    const b = [bar(60_000, 3, 'delayed')];
    const c = [bar(0, 9, 'synthetic')];
    expect(mergeBars(a, b, c).map((x) => [x.c, x.quality])).toEqual([[9, 'synthetic'], [3, 'delayed']]);
    expect(mergeBars(b, a)[1].quality).toBe('delayed');
  });
  it('stitches a tail strictly after primary', () => {
    expect(stitch([bar(0, 1)], [bar(0, 5, 'synthetic'), bar(60_000, 6, 'synthetic')]).map((b) => b.c)).toEqual([1, 6]);
  });
  it('aligns and slices', () => {
    expect(alignBars([bar(0, 1), bar(60_000, 2)], [bar(60_000, 3)]).length).toBe(1);
    const bs = [0, 1, 2, 3].map((i) => bar(i * MINUTE, i));
    expect(sliceRange(bs, MINUTE, 3 * MINUTE).map((b) => b.c)).toEqual([1, 2]);
  });
  it('resamples 5m with worst quality', () => {
    const start = etToUtc(2026, 12, 4, 9, 30);
    const bs = [0, 1, 2, 3, 4, 5].map((i) => bar(start + i * MINUTE, 100 + i, i === 2 ? 'synthetic' : 'delayed'));
    const r = resampleBars(bs, '5m');
    expect(r.length).toBe(2);
    expect(r[0]).toMatchObject({ t: start, o: 100, c: 104, h: 105, l: 99, v: 5, quality: 'synthetic' });
    expect(r[1].quality).toBe('delayed');
  });
  it('anchors 1d bars at 18:00 ET', () => {
    const bs = [bar(etToUtc(2026, 12, 3, 17, 58), 1), bar(etToUtc(2026, 12, 3, 18, 0), 2), bar(etToUtc(2026, 12, 4, 9, 30), 3)];
    const r = resampleBars(bs, '1d');
    expect(r.map((b) => b.t)).toEqual([etToUtc(2026, 12, 2, 18, 0), etToUtc(2026, 12, 3, 18, 0)]);
  });
  it('rounds to tick without float noise', () => {
    expect(roundToTick(21450.13, 0.25)).toBe(21450.25);
    expect(roundToTick(0.1 + 0.2, 0.01)).toBe(0.3);
    expect(worstQuality(['realtime', 'delayed'])).toBe('delayed');
  });
});
