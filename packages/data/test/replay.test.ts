import { describe, expect, it } from 'vitest';
import { partialBar, replayTime, ReplayProvider } from '../src/replay';

describe('replay', () => {
  const w = { startT: 1_000_000, endT: 1_000_000 + 60 * 60_000, speed: 30, loop: true };
  it('maps real time to replay time and loops', () => {
    expect(replayTime(0, 0, w)).toEqual({ t: w.startT, lap: 0 });
    expect(replayTime(2_000, 0, w).t).toBe(w.startT + 60_000);
    const lapMs = (w.endT - w.startT) / 30;
    expect(replayTime(lapMs + 2_000, 0, w)).toEqual({ t: w.startT + 60_000, lap: 1 });
    expect(replayTime(10 * lapMs, 0, { ...w, loop: false }).t).toBe(w.endT);
  });
  it('walks a partial bar along o→l→h→c for bullish bars', () => {
    const b = { t: 0, o: 10, h: 14, l: 8, c: 13, v: 100 };
    expect(partialBar(b, 0)).toMatchObject({ c: 10, h: 10, l: 10 });
    const mid = partialBar(b, 0.2); // total path 2+6+1=9, 1.8 into the first leg (down)
    expect(mid.c).toBeCloseTo(8.2);
    expect(mid.l).toBeCloseTo(8.2);
    expect(partialBar(b, 0.9)).toMatchObject({ h: 14, l: 8 });
    expect(partialBar(b, 1)).toEqual(b);
  });
  it('serves bars from memory with asOf cut', async () => {
    const bars = Array.from({ length: 10 }, (_, i) => ({ t: i * 60_000, o: 1, h: 2, l: 0, c: 1, v: 1 }));
    const p = new ReplayProvider({ NQ: bars }, () => 5 * 60_000);
    const got = await p.getBars('NQ', '1m', 0, 10 * 60_000);
    expect(got.length).toBe(5);
    expect(got[0].quality).toBe('replay');
    expect((await p.getBars('NQ', '5m', 0, 10 * 60_000)).length).toBe(1);
  });
});
