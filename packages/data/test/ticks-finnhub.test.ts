import { describe, expect, it } from 'vitest';
import { TickBarBuilder } from '../src/ticks';
import { FinnhubClient, parseFinnhubMessage } from '../src/finnhub';

describe('TickBarBuilder', () => {
  it('builds 1m bars and reports closes', () => {
    const b = new TickBarBuilder({ quality: 'synthetic', transform: (p) => p * 2 });
    const t0 = Date.UTC(2026, 11, 4, 14, 30);
    expect(b.push({ t: t0 + 1000, price: 10, size: 5 })!.bar).toMatchObject({ t: t0, o: 20, h: 20, l: 20, c: 20, v: 5, quality: 'synthetic' });
    b.push({ t: t0 + 2000, price: 11, size: 1 });
    const u = b.push({ t: t0 + 3000, price: 9 })!;
    expect(u.bar).toMatchObject({ h: 22, l: 18, c: 18, v: 6 });
    const n = b.push({ t: t0 + 61_000, price: 10 })!;
    expect(n.closed).toMatchObject({ t: t0, c: 18 });
    expect(n.bar.t).toBe(t0 + 60_000);
    expect(b.push({ t: t0 + 5000, price: 1 })).toBeNull(); // late tick
  });
});

describe('Finnhub', () => {
  it('parses trades, pings, errors', () => {
    const m = parseFinnhubMessage(JSON.stringify({ type: 'trade', data: [{ s: 'SPY', p: 600.1, t: 2, v: 3 }, { s: 'QQQ', p: 512.5, t: 1, v: 100 }, { s: 'AAPL', p: 1, t: 1 }] }));
    expect(m.kind).toBe('trades');
    if (m.kind === 'trades') expect(m.ticks.map((t) => t.symbol)).toEqual(['QQQ', 'SPY']);
    expect(parseFinnhubMessage('{"type":"ping"}').kind).toBe('ping');
    expect(parseFinnhubMessage('{"type":"error","msg":"bad token"}')).toEqual({ kind: 'error', message: 'bad token' });
    expect(parseFinnhubMessage('nope').kind).toBe('unknown');
  });

  it('subscribes on open, emits ticks, reconnects with backoff', () => {
    const sockets: FakeWs[] = [];
    class FakeWs {
      readyState = 0;
      sent: string[] = [];
      onopen: ((e: unknown) => void) | null = null;
      onmessage: ((e: { data: unknown }) => void) | null = null;
      onclose: ((e: unknown) => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      constructor(public url: string) { sockets.push(this); }
      send(d: string) { this.sent.push(d); }
      close() { this.readyState = 3; }
      open() { this.readyState = 1; this.onopen?.({}); }
    }
    const timers: Array<{ fn: () => void; ms: number }> = [];
    const c = new FinnhubClient({ token: 'k', WebSocket: FakeWs, setTimeout: (fn, ms) => timers.push({ fn, ms }), clearTimeout: () => undefined });
    const got: number[] = [];
    const off = c.subscribe(['QQQ'], (t) => got.push(t.price));
    expect(sockets[0].url).toBe('wss://ws.finnhub.io?token=k');
    sockets[0].open();
    expect(sockets[0].sent).toEqual(['{"type":"subscribe","symbol":"QQQ"}']);
    sockets[0].onmessage?.({ data: JSON.stringify({ type: 'trade', data: [{ s: 'QQQ', p: 1.5, t: 1, v: 1 }] }) });
    expect(got).toEqual([1.5]);
    sockets[0].onclose?.({});
    expect(timers[0].ms).toBe(1000);
    timers[0].fn();
    expect(sockets.length).toBe(2);
    sockets[1].open();
    expect(sockets[1].sent[0]).toContain('QQQ');
    off();
    expect(c.state).toBe('closed');
  });
});
