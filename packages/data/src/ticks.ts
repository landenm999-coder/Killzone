/** Ticks → 1m bars. */
import type { DataQuality, QualifiedBar, Tick } from '@kz/core';
import { MINUTE, floorTo } from './time';

export interface TickBarUpdate {
  /** The bar currently forming (after this tick). */
  bar: QualifiedBar;
  /** The previous bar, if this tick opened a new minute. */
  closed?: QualifiedBar;
}

/** Builds 1m (or barMs) bars from a tick stream for one symbol. Late ticks for closed bars are ignored. */
export class TickBarBuilder {
  private cur: QualifiedBar | null = null;
  constructor(private readonly opts: { quality?: DataQuality; barMs?: number; transform?: (price: number) => number } = {}) {}

  push(tick: Pick<Tick, 't' | 'price' | 'size'>): TickBarUpdate | null {
    const barMs = this.opts.barMs ?? MINUTE;
    const t = floorTo(tick.t, barMs);
    const px = this.opts.transform ? this.opts.transform(tick.price) : tick.price;
    if (!Number.isFinite(px)) return null;
    const v = tick.size ?? 0;
    if (this.cur && t < this.cur.t) return null; // late tick
    if (!this.cur || t > this.cur.t) {
      const closed = this.cur ?? undefined;
      this.cur = { t, o: px, h: px, l: px, c: px, v, quality: this.opts.quality ?? 'realtime' };
      return { bar: { ...this.cur }, closed };
    }
    const b = this.cur;
    b.h = Math.max(b.h, px);
    b.l = Math.min(b.l, px);
    b.c = px;
    b.v += v;
    return { bar: { ...b } };
  }

  /** Seed with an existing (possibly partial) bar so ticks continue it. */
  seed(bar: QualifiedBar | null): void {
    this.cur = bar ? { ...bar } : null;
  }

  current(): QualifiedBar | null {
    return this.cur ? { ...this.cur } : null;
  }
}
