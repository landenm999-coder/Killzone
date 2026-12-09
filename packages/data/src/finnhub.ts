/**
 * Finnhub trade WebSocket (browser only — the free key is the user's own and lives in their settings).
 *   wss://ws.finnhub.io?token=KEY
 *   → {"type":"subscribe","symbol":"QQQ"}
 *   ← {"type":"trade","data":[{"s":"QQQ","p":512.31,"t":1733500000123,"v":100,"c":["1","12"]}]}
 *   ← {"type":"ping"}   ← {"type":"error","msg":"..."}
 */
import type { FeedSymbol, Tick, Unsubscribe } from '@kz/core';

export type FinnhubMessage =
  | { kind: 'trades'; ticks: Tick[] }
  | { kind: 'ping' }
  | { kind: 'error'; message: string }
  | { kind: 'unknown' };

const PROXIES: ReadonlySet<string> = new Set(['QQQ', 'SPY']);

export function parseFinnhubMessage(raw: string): FinnhubMessage {
  let msg: { type?: string; data?: unknown; msg?: string };
  try {
    msg = JSON.parse(raw);
  } catch {
    return { kind: 'unknown' };
  }
  if (msg.type === 'ping') return { kind: 'ping' };
  if (msg.type === 'error') return { kind: 'error', message: String(msg.msg ?? 'Finnhub error') };
  if (msg.type === 'trade' && Array.isArray(msg.data)) {
    const ticks: Tick[] = [];
    for (const d of msg.data as Array<{ s?: string; p?: number; t?: number; v?: number }>) {
      if (!d || typeof d.s !== 'string' || !PROXIES.has(d.s)) continue;
      if (typeof d.p !== 'number' || !Number.isFinite(d.p) || typeof d.t !== 'number') continue;
      ticks.push({ symbol: d.s as FeedSymbol, t: d.t, price: d.p, size: typeof d.v === 'number' ? d.v : 0, quality: 'realtime' });
    }
    ticks.sort((a, b) => a.t - b.t);
    return { kind: 'trades', ticks };
  }
  return { kind: 'unknown' };
}

export type FinnhubStatus = 'idle' | 'connecting' | 'open' | 'closed' | 'error';

interface WsLike {
  readyState: number;
  send(data: string): void;
  close(): void;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  onerror: ((ev: unknown) => void) | null;
}

export interface FinnhubClientOptions {
  token: string;
  url?: string;
  /** Injected for tests; defaults to globalThis.WebSocket. */
  WebSocket?: new (url: string) => WsLike;
  /** Reconnect backoff, ms. */
  minBackoff?: number;
  maxBackoff?: number;
  setTimeout?: (fn: () => void, ms: number) => unknown;
  clearTimeout?: (h: unknown) => void;
}

/** Reconnecting Finnhub trade stream with ref-counted symbol subscriptions. */
export class FinnhubClient {
  private ws: WsLike | null = null;
  private status: FinnhubStatus = 'idle';
  private readonly symbols = new Map<string, number>();
  private readonly tickListeners = new Set<(t: Tick) => void>();
  private readonly statusListeners = new Set<(s: FinnhubStatus, err?: string) => void>();
  private backoff: number;
  private timer: unknown = null;
  private stopped = false;

  constructor(private readonly opts: FinnhubClientOptions) {
    this.backoff = opts.minBackoff ?? 1000;
  }

  get state(): FinnhubStatus {
    return this.status;
  }

  onStatus(cb: (s: FinnhubStatus, err?: string) => void): Unsubscribe {
    this.statusListeners.add(cb);
    return () => this.statusListeners.delete(cb);
  }

  /** Subscribe to ticks for symbols; connects lazily. */
  subscribe(symbols: FeedSymbol[], onTick: (t: Tick) => void): Unsubscribe {
    this.stopped = false;
    this.tickListeners.add(onTick);
    for (const s of symbols) {
      const n = this.symbols.get(s) ?? 0;
      this.symbols.set(s, n + 1);
      if (n === 0 && this.ws?.readyState === 1) this.ws.send(JSON.stringify({ type: 'subscribe', symbol: s }));
    }
    this.ensure();
    return () => {
      this.tickListeners.delete(onTick);
      for (const s of symbols) {
        const n = (this.symbols.get(s) ?? 1) - 1;
        if (n <= 0) {
          this.symbols.delete(s);
          if (this.ws?.readyState === 1) this.ws.send(JSON.stringify({ type: 'unsubscribe', symbol: s }));
        } else this.symbols.set(s, n);
      }
      if (!this.tickListeners.size) this.close();
    };
  }

  close(): void {
    this.stopped = true;
    if (this.timer != null) (this.opts.clearTimeout ?? clearTimeout)(this.timer as ReturnType<typeof setTimeout>);
    this.timer = null;
    const ws = this.ws;
    this.ws = null;
    if (ws) {
      ws.onclose = null;
      try { ws.close(); } catch { /* ignore */ }
    }
    this.setStatus('closed');
  }

  private ensure(): void {
    if (this.ws || this.stopped) return;
    const Ctor = this.opts.WebSocket ?? (globalThis as unknown as { WebSocket?: new (url: string) => WsLike }).WebSocket;
    if (!Ctor) {
      this.setStatus('error', 'WebSocket unavailable');
      return;
    }
    const url = `${this.opts.url ?? 'wss://ws.finnhub.io'}?token=${encodeURIComponent(this.opts.token)}`;
    this.setStatus('connecting');
    const ws = new Ctor(url);
    this.ws = ws;
    ws.onopen = () => {
      this.backoff = this.opts.minBackoff ?? 1000;
      this.setStatus('open');
      for (const s of this.symbols.keys()) ws.send(JSON.stringify({ type: 'subscribe', symbol: s }));
    };
    ws.onmessage = (ev) => {
      const m = parseFinnhubMessage(String(ev.data));
      if (m.kind === 'trades') for (const t of m.ticks) this.tickListeners.forEach((cb) => cb(t));
      else if (m.kind === 'error') this.setStatus('error', m.message);
    };
    ws.onerror = () => this.setStatus('error', 'Finnhub socket error');
    ws.onclose = () => {
      this.ws = null;
      if (this.stopped) return;
      this.setStatus('closed');
      const wait = this.backoff;
      this.backoff = Math.min(this.backoff * 2, this.opts.maxBackoff ?? 30_000);
      this.timer = (this.opts.setTimeout ?? setTimeout)(() => {
        this.timer = null;
        this.ensure();
      }, wait);
    };
  }

  private setStatus(s: FinnhubStatus, err?: string): void {
    this.status = s;
    this.statusListeners.forEach((cb) => cb(s, err));
  }
}
