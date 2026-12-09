/** Replay: in-memory provider + a looping, speed-scaled clock. */
import type { Bar, FeedSymbol, MarketDataProvider, QualifiedBar, Timeframe } from '@kz/core';
import { resampleBars, sliceRange, withQuality } from './bars';

export class ReplayProvider implements MarketDataProvider {
  readonly id = 'replay';
  readonly quality = 'replay' as const;
  private readonly data = new Map<string, QualifiedBar[]>();

  /** @param bars 1m bars keyed by feed symbol or root. */
  constructor(bars: Partial<Record<string, Bar[]>>, private readonly asOf?: () => number) {
    for (const [k, v] of Object.entries(bars)) if (v) this.data.set(k, withQuality(v, 'replay').sort((a, b) => a.t - b.t));
  }

  async getBars(symbol: FeedSymbol | string, tf: Timeframe, from: number, to: number): Promise<QualifiedBar[]> {
    const all = this.data.get(symbol) ?? [];
    const end = this.asOf ? Math.min(to, this.asOf()) : to;
    const oneMin = sliceRange(all, from, end);
    return tf === '1m' ? oneMin : resampleBars(oneMin, tf);
  }
}

export interface ReplayWindow {
  /** Market time the replay starts at. */
  startT: number;
  /** Market time the replay ends (then loops). */
  endT: number;
  /** Market ms per real ms. */
  speed: number;
  loop: boolean;
}

/**
 * Market time for a real time, given the real time the replay was anchored at.
 * Pure: pass the real clock in.
 */
export function replayTime(realNow: number, anchorReal: number, w: ReplayWindow): { t: number; lap: number } {
  const span = Math.max(1, w.endT - w.startT);
  const elapsed = Math.max(0, (realNow - anchorReal) * w.speed);
  if (!w.loop) return { t: Math.min(w.endT, w.startT + elapsed), lap: 0 };
  return { t: w.startT + (elapsed % span), lap: Math.floor(elapsed / span) };
}

/**
 * A forming bar as seen part-way through its minute: walks o → (l,h or h,l) → c so the last candle
 * moves the way a real one would. f in [0,1].
 */
export function partialBar<T extends Bar>(bar: T, f: number): T {
  if (f >= 1) return { ...bar };
  const x = Math.max(0, f);
  const bullish = bar.c >= bar.o;
  // Path: bullish o→l→h→c, bearish o→h→l→c. Segment weights by distance.
  const p1 = bullish ? bar.l : bar.h;
  const p2 = bullish ? bar.h : bar.l;
  const pts = [bar.o, p1, p2, bar.c];
  const segs = [Math.abs(p1 - bar.o), Math.abs(p2 - p1), Math.abs(bar.c - p2)];
  const total = segs.reduce((a, b) => a + b, 0) || 1;
  let dist = x * total;
  let price = bar.o;
  let h = bar.o, l = bar.o;
  for (let i = 0; i < 3; i++) {
    if (dist >= segs[i]) {
      dist -= segs[i];
      price = pts[i + 1];
    } else {
      const dir = Math.sign(pts[i + 1] - pts[i]);
      price = pts[i] + dir * dist;
      dist = 0;
    }
    h = Math.max(h, price);
    l = Math.min(l, price);
    if (dist <= 0) break;
  }
  return { ...bar, h, l, c: price, v: Math.round(bar.v * x) };
}
