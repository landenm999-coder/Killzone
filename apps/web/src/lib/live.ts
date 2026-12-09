/**
 * Live market feed for the UI (docs/API.md).
 * Demo: the replay clock + fixture bars (30×, looping).
 * Real: /api/bars history (delayed futures + synthetic tail), Finnhub ticks for QQQ/SPY → synthetic last candle
 * when a key is configured, otherwise polling /api/bars every 15 s.
 */
import type { DataQuality, EngineSnapshot, ProxySymbol, QualifiedBar, Root, Setup, Unsubscribe } from '@kz/core';
import { FinnhubClient, MINUTE, TickBarBuilder, floorMinute, mergeBars } from '@kz/data';
import { isDemoEnv, publicEnv } from './env';
import { demoReplay } from './demo/replay';
import { fetchBars, getSettings } from './api';
import { runEngine } from './engine-bridge';

export interface LiveBarsUpdate {
  /** Full current 1m history (oldest first), forming bar last. On a demo loop this shrinks: treat `last.t` going backwards as a reset. */
  bars: QualifiedBar[];
  /** The newest (possibly forming) bar. Same t as the previous `last` = replace it. */
  last: QualifiedBar;
  quality: DataQuality;
}

const PROXY: Record<Root, ProxySymbol> = { NQ: 'QQQ', ES: 'SPY' };
const LOOKBACK = 10 * 24 * 60 * MINUTE;
const POLL_MS = 15_000;
const POLL_WITH_TICKS_MS = 60_000;

/* ───────────────────────── Clock ───────────────────────── */

/** Market clock: real time, or the replay clock in demo mode. Use instead of Date.now() in UI. */
export function now(): number {
  return isDemoEnv() ? demoReplay().now() : Date.now();
}

export function onClock(cb: (t: number) => void): Unsubscribe {
  if (isDemoEnv()) return demoReplay().onClock(cb);
  const id = setInterval(() => cb(Date.now()), 1000);
  cb(Date.now());
  return () => clearInterval(id);
}

/* ───────────────────────── Bars ───────────────────────── */

export function subscribeLiveBars(root: Root, cb: (u: LiveBarsUpdate) => void): Unsubscribe {
  if (isDemoEnv()) return demoReplay().subscribeBars(root, cb);
  return realFeed(root).subscribe(cb);
}

class RealFeed {
  private bars: QualifiedBar[] = [];
  private ratio: number | null = null;
  private listeners = new Set<(u: LiveBarsUpdate) => void>();
  private poll: ReturnType<typeof setInterval> | null = null;
  private finnhub: FinnhubClient | null = null;
  private stopTicks: Unsubscribe | null = null;
  private builder: TickBarBuilder | null = null;
  private started = false;
  private lastClosedMinute = 0;
  readonly minuteListeners = new Set<() => void>();

  constructor(readonly root: Root) {}

  subscribe(cb: (u: LiveBarsUpdate) => void): Unsubscribe {
    this.listeners.add(cb);
    if (this.bars.length) cb(this.update());
    if (!this.started) void this.start();
    return () => {
      this.listeners.delete(cb);
      if (!this.listeners.size && !this.minuteListeners.size) this.stop();
    };
  }

  current(): QualifiedBar[] {
    return this.bars;
  }

  ensureStarted(): void {
    if (!this.started) void this.start();
  }

  private update(): LiveBarsUpdate {
    const last = this.bars[this.bars.length - 1];
    return { bars: this.bars, last, quality: last?.quality ?? 'delayed' };
  }

  private emit(): void {
    if (!this.bars.length) return;
    const u = this.update();
    this.listeners.forEach((cb) => cb(u));
    const closed = floorMinute(Date.now()) - MINUTE;
    if (closed > this.lastClosedMinute) {
      this.lastClosedMinute = closed;
      this.minuteListeners.forEach((cb) => cb());
    }
  }

  private async start(): Promise<void> {
    this.started = true;
    const t = Date.now();
    try {
      const res = await fetchBars(this.root, '1m', t - LOOKBACK, t + MINUTE);
      this.bars = res.bars;
      this.ratio = res.synthetic?.ratio ?? null;
      this.emit();
    } catch (e) {
      console.error(`[killzone] loading ${this.root} bars failed`, e);
    }
    let key = publicEnv.finnhubKey;
    try {
      key = (await getSettings()).data.finnhubKey || key;
    } catch { /* settings unavailable: no ticks */ }
    if (!this.started) return;
    if (key) this.startTicks(key);
    this.poll = setInterval(() => void this.refresh(), key ? POLL_WITH_TICKS_MS : POLL_MS);
  }

  private startTicks(key: string): void {
    this.finnhub = sharedFinnhub(key);
    this.builder = new TickBarBuilder({ quality: 'synthetic', transform: (p) => (this.ratio ? Math.round((p * this.ratio) / 0.25) * 0.25 : NaN) });
    this.stopTicks = this.finnhub.subscribe([PROXY[this.root]], (tick) => {
      if (tick.symbol !== PROXY[this.root] || !this.ratio || !this.builder) return;
      const last = this.bars[this.bars.length - 1];
      const tm = floorMinute(tick.t);
      // Never overwrite real (delayed/realtime) futures minutes with synthetic ones.
      if (last && tm < last.t) return;
      if (last && tm === last.t && last.quality !== 'synthetic') return;
      if (!this.builder.current() && last && last.t === tm) this.builder.seed(last);
      const u = this.builder.push(tick);
      if (!u) return;
      if (last && last.t === u.bar.t) this.bars = [...this.bars.slice(0, -1), u.bar];
      else this.bars = [...this.bars, u.bar];
      this.emit();
    });
  }

  private async refresh(): Promise<void> {
    const t = Date.now();
    const last = this.bars[this.bars.length - 1];
    // Re-fetch the last 20 minutes: delayed futures replace synthetic minutes as they arrive.
    const from = last ? Math.min(last.t, t - 20 * MINUTE) - 20 * MINUTE : t - LOOKBACK;
    try {
      const res = await fetchBars(this.root, '1m', from, t + MINUTE);
      if (res.synthetic?.ratio) this.ratio = res.synthetic.ratio;
      const forming = this.builder?.current();
      const tail = forming && (!res.bars.length || forming.t > res.bars[res.bars.length - 1].t) ? [forming] : [];
      this.bars = mergeBars(this.bars.filter((b) => b.t < from || b.quality !== 'synthetic'), res.bars, tail);
      this.emit();
    } catch (e) {
      console.warn(`[killzone] ${this.root} poll failed`, e);
    }
  }

  private stop(): void {
    this.started = false;
    if (this.poll) clearInterval(this.poll);
    this.poll = null;
    this.stopTicks?.();
    this.stopTicks = null;
    this.builder = null;
  }
}

const feeds = new Map<Root, RealFeed>();
function realFeed(root: Root): RealFeed {
  let f = feeds.get(root);
  if (!f) feeds.set(root, (f = new RealFeed(root)));
  return f;
}

let finnhub: { key: string; client: FinnhubClient } | null = null;
function sharedFinnhub(key: string): FinnhubClient {
  if (!finnhub || finnhub.key !== key) {
    finnhub?.client.close();
    finnhub = { key, client: new FinnhubClient({ token: key }) };
  }
  return finnhub.client;
}

/* ───────────────────────── Engine snapshot (extension, see docs/API.md) ───────────────────────── */

/**
 * Engine snapshot (levels, swings, FVGs, breaks, setups) for the desk overlays, recomputed on every closed minute.
 * Demo: from the replay. Real: runEngine client-side over the live NQ + ES bars.
 */
export function subscribeSnapshot(cb: (s: EngineSnapshot) => void): Unsubscribe {
  if (isDemoEnv()) return demoReplay().onSnapshot(cb);
  const nq = realFeed('NQ');
  const es = realFeed('ES');
  let disposed = false;
  let pending: ReturnType<typeof setTimeout> | null = null;
  const run = () => {
    if (pending || disposed) return;
    pending = setTimeout(async () => {
      pending = null;
      try {
        const settings = await getSettings();
        const asOf = floorMinute(Date.now());
        const cut = (bs: QualifiedBar[]) => bs.filter((b) => b.t < asOf);
        if (!nq.current().length && !es.current().length) return;
        cb(runEngine({ bars: { NQ: cut(nq.current()), ES: cut(es.current()) }, config: settings.engine, asOf }));
      } catch (e) {
        console.error('[killzone] client engine run failed', e);
      }
    }, 50);
  };
  nq.minuteListeners.add(run);
  es.minuteListeners.add(run);
  nq.ensureStarted();
  es.ensureStarted();
  // Initial run once history is in.
  const first = setTimeout(run, 1500);
  return () => {
    disposed = true;
    clearTimeout(first);
    if (pending) clearTimeout(pending);
    nq.minuteListeners.delete(run);
    es.minuteListeners.delete(run);
  };
}

/** Demo only: setups list changes (real mode: use listSetups + subscribeAlerts). */
export function subscribeDemoSetups(cb: (s: Setup[]) => void): Unsubscribe {
  if (!isDemoEnv()) return () => undefined;
  return demoReplay().onSetups(cb);
}

/** Demo replay info for a status badge ("Replay · fixture 2026-12-04 · 30×"); null in real mode. */
export function replayInfo(): { label: string; source: 'fixture' | 'generated'; speed: number; start: number; end: number } | null {
  return isDemoEnv() ? demoReplay().info() : null;
}

/** Demo only: restart the replay from 08:45 ET. */
export function restartReplay(): void {
  if (isDemoEnv()) demoReplay().restart();
}
