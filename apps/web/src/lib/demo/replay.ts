/**
 * Demo replay controller (browser singleton).
 * Replays a fixture day from 08:45 ET at 30× speed, looping. On every closed replay minute it re-runs the
 * engine (as of that minute), diffs the setups and emits alerts — the same path the server scanner uses.
 */
import type { Alert, EngineSnapshot, QualifiedBar, Root, Setup } from '@kz/core';
import { floorMinute, lowerBound, MINUTE, partialBar, replayTime, roundToTick, withQuality, type ReplayWindow } from '@kz/data';
import { diffSetups, shouldNotify } from '../alerts-diff';
import { runEngine } from '../engine-bridge';
import { demoStore } from './store';
import { generateDemoMarket } from './generate';

export interface DemoMarket {
  bars: Record<Root, QualifiedBar[]>;
  replayStart: number;
  replayEnd: number;
  label: string;
  source: 'fixture' | 'generated';
}

export interface LiveBarsUpdate {
  bars: QualifiedBar[];
  last: QualifiedBar;
  quality: 'replay';
}

const SPEED = 30;
const TICK_MS = 250;
const ANCHOR_KEY = 'kz.demo.anchor';
/** Engine look-back handed to runEngine (prior days for PDH/PWH etc.). */
const ENGINE_LOOKBACK = 10 * 24 * 60 * MINUTE;

async function loadMarket(): Promise<DemoMarket> {
  try {
    const res = await fetch('/demo/market.json', { cache: 'force-cache' });
    if (res.ok) {
      type Compact = Array<[number, number, number, number, number, number]>;
      const j = (await res.json()) as { bars?: Partial<Record<Root, Compact>>; replayStart?: number; replayEnd?: number; label?: string };
      const expand = (c: Compact): QualifiedBar[] => c.map(([t, o, h, l, cl, v]) => ({ t, o, h, l, c: cl, v, quality: 'replay' }));
      if (j.bars?.NQ?.length && j.bars?.ES?.length && j.replayStart && j.replayEnd) {
        return { bars: { NQ: expand(j.bars.NQ), ES: expand(j.bars.ES) }, replayStart: j.replayStart, replayEnd: j.replayEnd, label: j.label ?? 'fixture', source: 'fixture' };
      }
    }
  } catch { /* fall back to generated */ }
  const g = generateDemoMarket();
  return {
    bars: { NQ: withQuality(g.bars.NQ, 'replay'), ES: withQuality(g.bars.ES, 'replay') },
    replayStart: g.replayStart,
    replayEnd: g.replayEnd,
    label: `generated ${g.date}`,
    source: 'generated',
  };
}

type Listener<T> = (v: T) => void;

class DemoReplay {
  private market: DemoMarket | null = null;
  private loading: Promise<DemoMarket> | null = null;
  private anchorReal = 0;
  private window: ReplayWindow | null = null;
  private lap = -1;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastMinute = -Infinity;
  private engineBusy = false;
  private enginePending = false;
  private setups = new Map<string, Setup>();
  private snapshot: EngineSnapshot | null = null;
  private readonly clockL = new Set<Listener<number>>();
  private readonly barL = new Map<Root, Set<Listener<LiveBarsUpdate>>>();
  private readonly snapL = new Set<Listener<EngineSnapshot>>();
  private readonly alertL = new Set<Listener<Alert>>();
  private readonly setupL = new Set<Listener<Setup[]>>();

  /** Replay market time (falls back to the real clock until the market is loaded). */
  now(): number {
    if (!this.window) {
      const cached = this.readAnchor();
      if (cached) return replayTime(Date.now(), cached.anchorReal, { startT: cached.startT, endT: cached.endT, speed: SPEED, loop: true }).t;
      return Date.now();
    }
    return replayTime(Date.now(), this.anchorReal, this.window).t;
  }

  info(): { label: string; source: DemoMarket['source']; speed: number; start: number; end: number } | null {
    return this.market ? { label: this.market.label, source: this.market.source, speed: SPEED, start: this.market.replayStart, end: this.market.replayEnd } : null;
  }

  ready(): Promise<DemoMarket> {
    if (this.market) return Promise.resolve(this.market);
    if (!this.loading) {
      this.loading = loadMarket().then((m) => {
        this.market = m;
        this.window = { startT: m.replayStart, endT: m.replayEnd, speed: SPEED, loop: true };
        const cached = this.readAnchor();
        this.anchorReal = cached && cached.startT === m.replayStart && cached.endT === m.replayEnd ? cached.anchorReal : Date.now();
        this.writeAnchor();
        this.ensureTimer();
        return m;
      });
    }
    return this.loading;
  }

  /** Restart the replay from 08:45 ET. */
  restart(): void {
    this.anchorReal = Date.now();
    this.writeAnchor();
    this.lap = -1;
    this.tick();
  }

  onClock(cb: Listener<number>): () => void {
    this.clockL.add(cb);
    void this.ready();
    this.ensureTimer();
    return () => { this.clockL.delete(cb); };
  }

  subscribeBars(root: Root, cb: Listener<LiveBarsUpdate>): () => void {
    let set = this.barL.get(root);
    if (!set) this.barL.set(root, (set = new Set()));
    set.add(cb);
    void this.ready().then(() => {
      const u = this.view(root);
      if (u && set!.has(cb)) cb(u);
    });
    this.ensureTimer();
    return () => { set!.delete(cb); };
  }

  onSnapshot(cb: Listener<EngineSnapshot>): () => void {
    this.snapL.add(cb);
    if (this.snapshot) cb(this.snapshot);
    void this.ready();
    this.ensureTimer();
    return () => { this.snapL.delete(cb); };
  }

  onAlert(cb: Listener<Alert>): () => void {
    this.alertL.add(cb);
    void this.ready();
    this.ensureTimer();
    return () => { this.alertL.delete(cb); };
  }

  onSetups(cb: Listener<Setup[]>): () => void {
    this.setupL.add(cb);
    void this.ready();
    this.ensureTimer();
    return () => { this.setupL.delete(cb); };
  }

  async currentSetups(): Promise<Setup[]> {
    await this.ready();
    if (!this.snapshot) await this.runEngineNow();
    return [...this.setups.values()];
  }

  async closedBars(root: Root, from: number, to: number): Promise<QualifiedBar[]> {
    const m = await this.ready();
    const all = m.bars[root];
    const cut = Math.min(to, floorMinute(this.now()));
    return all.slice(lowerBound(all, from), lowerBound(all, cut));
  }

  /* ───────────── internals ───────────── */

  private ensureTimer(): void {
    if (this.timer || typeof window === 'undefined') return;
    this.timer = setInterval(() => this.tick(), TICK_MS);
  }

  private view(root: Root): LiveBarsUpdate | null {
    const m = this.market;
    if (!m) return null;
    const t = this.now();
    const minute = floorMinute(t);
    const all = m.bars[root];
    const idx = lowerBound(all, minute);
    const closed = all.slice(0, idx);
    const forming = all[idx] && all[idx].t === minute ? all[idx] : null;
    if (!forming) {
      const last = closed[closed.length - 1];
      return last ? { bars: closed, last, quality: 'replay' } : null;
    }
    const p = partialBar(forming, (t - minute) / MINUTE);
    const live: QualifiedBar = { ...p, h: roundToTick(p.h, 0.25), l: roundToTick(p.l, 0.25), c: roundToTick(p.c, 0.25) };
    return { bars: [...closed, live], last: live, quality: 'replay' };
  }

  private tick(): void {
    if (!this.market || !this.window) return;
    const { t, lap } = replayTime(Date.now(), this.anchorReal, this.window);
    if (lap !== this.lap) {
      // New lap: forget replay state so setups form again from scratch.
      this.lap = lap;
      this.setups.clear();
      this.snapshot = null;
      this.lastMinute = -Infinity;
      demoStore.setAlerts([]);
    }
    this.clockL.forEach((cb) => cb(t));
    for (const [root, set] of this.barL) {
      if (!set.size) continue;
      const u = this.view(root);
      if (u) set.forEach((cb) => cb(u));
    }
    const minute = floorMinute(t);
    if (minute > this.lastMinute) {
      this.lastMinute = minute;
      void this.runEngineNow();
    }
  }

  private async runEngineNow(): Promise<void> {
    if (!this.market) return;
    if (this.engineBusy) { this.enginePending = true; return; }
    this.engineBusy = true;
    try {
      // Yield so the UI paints the new bar first.
      await new Promise((r) => setTimeout(r, 0));
      const asOf = floorMinute(this.now());
      const bars: Partial<Record<Root, QualifiedBar[]>> = {};
      for (const root of ['NQ', 'ES'] as Root[]) {
        const all = this.market.bars[root];
        bars[root] = all.slice(lowerBound(all, asOf - ENGINE_LOOKBACK), lowerBound(all, asOf));
      }
      const settings = demoStore.settings();
      const started = performance.now();
      const snap = runEngine({ bars, config: settings.engine, asOf });
      const ms = performance.now() - started;
      if (ms > 400) console.warn(`[killzone demo] engine run took ${ms.toFixed(0)} ms`);
      const { upserts, alerts } = diffSetups({ prev: this.setups.values(), next: snap.setups, asOf, maxAlertAgeMs: 10 * MINUTE });
      for (const s of upserts) this.setups.set(s.id, s);
      this.snapshot = snap;
      this.snapL.forEach((cb) => cb(snap));
      if (upserts.length) this.setupL.forEach((cb) => cb([...this.setups.values()]));
      if (alerts.length) {
        const existing = demoStore.alerts();
        const ids = new Set(existing.map((a) => a.id));
        const fresh = alerts.filter((a) => !ids.has(a.id)).map(({ key: _k, score: _s, ...a }) => a as Alert);
        demoStore.setAlerts([...fresh.slice().reverse(), ...existing]);
        for (const a of alerts) {
          if (ids.has(a.id)) continue;
          const { key: _k, score: _s, ...plain } = a;
          this.alertL.forEach((cb) => cb(plain));
          if (shouldNotify(a, settings.notifications, settings.ui.timezone, Date.now())) void localNotify(plain);
        }
      }
    } catch (e) {
      console.error('[killzone demo] engine run failed', e);
    } finally {
      this.engineBusy = false;
      if (this.enginePending) { this.enginePending = false; void this.runEngineNow(); }
    }
  }

  private readAnchor(): { anchorReal: number; startT: number; endT: number } | null {
    try {
      const raw = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(ANCHOR_KEY) : null;
      return raw ? JSON.parse(raw) : null;
    } catch { return null; }
  }

  private writeAnchor(): void {
    try {
      if (this.window) sessionStorage.setItem(ANCHOR_KEY, JSON.stringify({ anchorReal: this.anchorReal, startT: this.window.startT, endT: this.window.endT }));
    } catch { /* ignore */ }
  }
}

/** Demo stand-in for Web Push: a local notification through the service worker while push is "on". */
async function localNotify(a: Alert): Promise<void> {
  try {
    if (!demoStore.pushOn() || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    if (document.visibilityState === 'visible') return; // the in-app banner covers it
    const reg = await navigator.serviceWorker?.getRegistration();
    await reg?.showNotification(a.title, { body: a.body, tag: a.setupId ?? a.id, data: { url: a.setupId ? `/setups/${a.setupId}` : '/desk' } });
  } catch { /* best effort */ }
}

let instance: DemoReplay | null = null;
export function demoReplay(): DemoReplay {
  if (!instance) instance = new DemoReplay();
  return instance;
}
