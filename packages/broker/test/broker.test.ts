import { describe, expect, it, vi } from 'vitest';
import type { Fill, OrderRequest, Trade } from '@kz/core';
import { fillsToTrades, tradesToFills } from '../src/journal';
import { PaperBroker } from '../src/paper';
import { tradePnl } from '../src/pnl';
import { ProjectXAdapter, contractToSymbol, pxTradeToFill, toPxOrder } from '../src/projectx/adapter';
import { createBarBuilder } from '../src/projectx/realtime';
import { PxOrderType, PxSide } from '../src/projectx/types';
import { TradovateAdapter } from '../src/tradovate';
import { BROKERS, createBroker, projectXConfigFromEnv } from '../src/registry';
import { assertOrderAllowed } from '../src/safety';

const f = (id: string, side: 'Buy' | 'Sell', qty: number, price: number, t: number, fee = 0): Fill => ({ id, symbol: 'NQ', side, qty, price, t, fee });
const T0 = Date.UTC(2026, 11, 8, 15, 0); // 10:00 ET

describe('fillsToTrades', () => {
  it('pairs FIFO with partials and allocates fees', () => {
    const { trades, open } = fillsToTrades([
      f('1', 'Buy', 2, 100, T0, 4),
      f('2', 'Buy', 1, 102, T0 + 60_000, 2),
      f('3', 'Sell', 3, 110, T0 + 120_000, 6),
    ]);
    expect(open).toEqual([]);
    expect(trades.map((t) => [t.qty, t.entry, t.exit])).toEqual([
      [2, 100, 110],
      [1, 102, 110],
    ]);
    expect(trades[0].fees).toBe(8);
    expect(trades[0].source).toBe('broker');
    expect(trades.reduce((s, t) => s + tradePnl(t), 0)).toBe(2 * 10 * 20 + 1 * 8 * 20 - 12);
  });
  it('handles shorts, reversals and leaves open quantity', () => {
    const { trades, open } = fillsToTrades([f('1', 'Sell', 1, 100, T0), f('2', 'Buy', 3, 95, T0 + 60_000)]);
    expect(trades).toHaveLength(1);
    expect(trades[0]).toMatchObject({ side: 'Short', entry: 100, exit: 95, qty: 1 });
    expect(open).toEqual([expect.objectContaining({ side: 'Buy', qty: 2 })]);
  });
  it('uses the given timezone for journal date/time', () => {
    const { trades } = fillsToTrades([f('1', 'Buy', 1, 1, T0), f('2', 'Sell', 1, 2, T0 + 300_000)], { timezone: 'America/Denver' });
    expect(trades[0]).toMatchObject({ date: '2026-12-08', time: '08:00', exitTime: '08:05' });
  });
  it('ids are stable for dedupe', () => {
    const a = fillsToTrades([f('1', 'Buy', 1, 1, T0), f('2', 'Sell', 1, 2, T0 + 1)]).trades[0].id;
    const b = fillsToTrades([f('1', 'Buy', 1, 1, T0), f('2', 'Sell', 1, 2, T0 + 1)]).trades[0].id;
    expect(a).toBe(b);
  });
});

const trade = (o: Partial<Trade> = {}): Trade => ({
  id: 'j1',
  date: '2026-12-08',
  time: '09:45',
  exitTime: '10:05',
  symbol: 'MNQ',
  side: 'Short',
  qty: 2,
  entry: 21000,
  exit: 20980,
  fees: 2,
  mult: 2,
  mistakes: [],
  source: 'manual',
  ...o,
});

describe('PaperBroker', () => {
  it('journal trades round-trip through fills', () => {
    const fills = tradesToFills([trade()]);
    expect(fills).toHaveLength(2);
    const back = fillsToTrades(fills).trades[0];
    expect(tradePnl(back)).toBe(tradePnl(trade()));
  });
  it('balance = start + journal P&L, flat positions', async () => {
    const b = new PaperBroker({ accounts: [{ id: 'p', name: 'Paper', startBalance: 50_000, trades: [trade()] }] });
    expect(b.balance('p')).toBe(50_000 + 78);
    expect(await b.getPositions('p')).toEqual([]);
    expect(await b.getAccounts()).toEqual([{ id: 'p', name: 'Paper', balance: 50_078 }]);
  });
  it('simulated orders need order entry on and a confirmation', async () => {
    let enabled = false;
    const b = new PaperBroker({
      accounts: [{ id: 'p', name: 'Paper', startBalance: 50_000, trades: [] }],
      orderEntryEnabled: () => enabled,
      markPrice: () => 21000,
      now: () => T0,
    });
    const order: OrderRequest = { symbol: 'NQ', side: 'Buy', qty: 1, type: 'market', userConfirmed: true };
    await expect(b.placeOrder('p', order)).rejects.toMatchObject({ code: 'ORDER_ENTRY_DISABLED' });
    enabled = true;
    await expect(b.placeOrder('p', { ...order, userConfirmed: false } as unknown as OrderRequest)).rejects.toMatchObject({ code: 'NOT_CONFIRMED' });
    await b.placeOrder('p', order);
    expect(await b.getPositions('p')).toEqual([{ symbol: 'NQ', qty: 1, side: 'Long', avgPrice: 21000 }]);
  });
  it('unrealized P&L from the mark', async () => {
    let mark = 21000;
    const b = new PaperBroker({
      accounts: [{ id: 'p', name: 'Paper', startBalance: 0, trades: [] }],
      orderEntryEnabled: () => true,
      markPrice: () => mark,
    });
    await b.placeOrder('p', { symbol: 'NQ', side: 'Sell', qty: 2, type: 'market', userConfirmed: true });
    mark = 20990;
    expect(await b.unrealizedPnl('p')).toBe(400);
  });
});

describe('order safety gate', () => {
  const ok: OrderRequest = { symbol: 'NQ', side: 'Buy', qty: 1, type: 'limit', price: 100, userConfirmed: true };
  it('rejects bad quantities, missing prices and inverted brackets', () => {
    const ctx = { orderEntryEnabled: () => true };
    expect(() => assertOrderAllowed({ ...ok, qty: 0 }, ctx)).toThrow(/Quantity/);
    expect(() => assertOrderAllowed({ ...ok, price: undefined }, ctx)).toThrow(/needs a price/);
    expect(() => assertOrderAllowed({ ...ok, bracket: { stop: 110, target: 90 } }, ctx)).toThrow(/wrong sides/);
    expect(() => assertOrderAllowed(ok, ctx)).not.toThrow();
  });
  it('risk check blocks', () => {
    expect(() => assertOrderAllowed(ok, { orderEntryEnabled: () => true, preTradeCheck: () => ['Daily loss limit hit'] })).toThrow(/Daily loss/);
  });
});

describe('ProjectX adapter', () => {
  const base = { userName: 'u', apiKey: 'k', orderEntryEnabled: () => true };

  it('makes no network call while disabled (default)', async () => {
    const fetch = vi.fn();
    const px = new ProjectXAdapter({ ...base, fetch });
    await expect(px.connect()).rejects.toMatchObject({ code: 'NETWORK_DISABLED' });
    await expect(px.getAccounts()).rejects.toMatchObject({ code: 'NETWORK_DISABLED' });
    await expect(px.placeOrder('1', { symbol: 'NQ', side: 'Buy', qty: 1, type: 'market', userConfirmed: true })).rejects.toMatchObject({
      code: 'NETWORK_DISABLED',
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  function mockFetch() {
    const calls: { path: string; body: unknown; auth?: string }[] = [];
    const responses: Record<string, unknown> = {
      '/api/Auth/loginKey': { token: 'TOKEN' },
      '/api/Account/search': { accounts: [{ id: 7, name: '50KTC-1', balance: 50_250, canTrade: true, isVisible: true }] },
      '/api/Contract/search': {
        contracts: [{ id: 'CON.F.US.ENQ.H27', name: 'NQH7', description: 'E-mini NASDAQ', tickSize: 0.25, tickValue: 5, activeContract: true }],
      },
      '/api/Position/searchOpen': { positions: [{ id: 1, accountId: 7, contractId: 'CON.F.US.MNQ.H27', creationTimestamp: '', type: 2, size: 3, averagePrice: 21000 }] },
      '/api/Trade/search': {
        trades: [
          { id: 1, accountId: 7, contractId: 'CON.F.US.ENQ.H27', creationTimestamp: '2026-12-08T15:00:00Z', price: 21000, profitAndLoss: null, fees: 2.1, side: 0, size: 1, voided: false, orderId: 1 },
          { id: 2, accountId: 7, contractId: 'CON.F.US.ENQ.H27', creationTimestamp: '2026-12-08T15:05:00Z', price: 21010, profitAndLoss: 200, fees: 2.1, side: 1, size: 1, voided: false, orderId: 2 },
          { id: 3, accountId: 7, contractId: 'CON.F.US.ENQ.H27', creationTimestamp: '2026-12-08T15:06:00Z', price: 1, profitAndLoss: null, fees: 0, side: 0, size: 1, voided: true, orderId: 3 },
        ],
      },
      '/api/Order/place': { orderId: 99 },
    };
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      const path = new URL(url).pathname;
      calls.push({ path, body: JSON.parse(String(init.body)), auth: (init.headers as Record<string, string>).authorization });
      return new Response(JSON.stringify({ success: true, errorCode: 0, errorMessage: null, ...(responses[path] as object) }), { status: 200 });
    });
    return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
  }

  it('logs in, maps accounts, positions and fills when enabled', async () => {
    const m = mockFetch();
    const px = new ProjectXAdapter({ ...base, fetch: m.fetch, networkEnabled: true });
    await expect(px.getAccounts()).rejects.toMatchObject({ code: 'NOT_CONNECTED' });
    await px.connect();
    expect(m.calls[0]).toMatchObject({ path: '/api/Auth/loginKey', body: { userName: 'u', apiKey: 'k' } });
    expect(await px.getAccounts()).toEqual([{ id: '7', name: '50KTC-1', balance: 50_250 }]);
    expect(m.calls[1].auth).toBe('Bearer TOKEN');
    expect(await px.getPositions('7')).toEqual([{ symbol: 'MNQ', qty: 3, avgPrice: 21000, side: 'Short' }]);
    const fills = await px.getFills('7', 0);
    expect(fills).toHaveLength(2);
    const { trades } = await px.journalSince('7', 0);
    expect(trades).toHaveLength(1);
    expect(tradePnl(trades[0])).toBeCloseTo(200 - 4.2);
  });

  it('placeOrder enforces order entry + confirmation, then maps to the Gateway request', async () => {
    let on = false;
    const m = mockFetch();
    const px = new ProjectXAdapter({ ...base, orderEntryEnabled: () => on, fetch: m.fetch, networkEnabled: true });
    await px.connect();
    const order: OrderRequest = { symbol: 'NQ', side: 'Sell', qty: 2, type: 'limit', price: 21000, bracket: { stop: 21010, target: 20950 }, userConfirmed: true };
    await expect(px.placeOrder('7', order)).rejects.toMatchObject({ code: 'ORDER_ENTRY_DISABLED' });
    on = true;
    await expect(px.placeOrder('7', { ...order, userConfirmed: undefined } as unknown as OrderRequest)).rejects.toMatchObject({ code: 'NOT_CONFIRMED' });
    expect(m.calls.some((c) => c.path === '/api/Order/place')).toBe(false);
    expect(await px.placeOrder('7', order)).toEqual({ orderId: '99' });
    const placed = m.calls.find((c) => c.path === '/api/Order/place')!.body;
    expect(placed).toMatchObject({
      accountId: 7,
      contractId: 'CON.F.US.ENQ.H27',
      type: PxOrderType.Limit,
      side: PxSide.Ask,
      size: 2,
      limitPrice: 21000,
      stopLossBracket: { ticks: 40, type: PxOrderType.Stop },
      takeProfitBracket: { ticks: 200, type: PxOrderType.Limit },
    });
  });

  it('API errors surface as BrokerError', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ success: false, errorCode: 3, errorMessage: 'Invalid key' }))) as unknown as typeof globalThis.fetch;
    const px = new ProjectXAdapter({ ...base, fetch, networkEnabled: true });
    await expect(px.connect()).rejects.toThrow(/Invalid key/);
  });

  it('helpers', () => {
    expect(contractToSymbol('CON.F.US.EP.Z26')).toBe('ES');
    expect(contractToSymbol('CON.F.US.MES.Z26')).toBe('MES');
    expect(contractToSymbol('CON.F.US.GCE.Z26')).toBeNull();
    expect(pxTradeToFill({ id: 1, accountId: 1, contractId: 'CON.F.US.ENQ.Z26', creationTimestamp: '2026-12-08T15:00:00Z', price: 1, profitAndLoss: null, fees: 1, side: 1, size: 1, voided: false, orderId: 1 })?.side).toBe('Sell');
    expect(() => toPxOrder(1, 'c', { symbol: 'NQ', side: 'Buy', qty: 1, type: 'market', bracket: { stop: 1, target: 2 }, userConfirmed: true }, 0.25)).toThrow(/reference price/);
    expect(toPxOrder(1, 'c', { symbol: 'NQ', side: 'Buy', qty: 1, type: 'stop', price: 5, userConfirmed: true }, 0.25)).toMatchObject({ type: PxOrderType.Stop, stopPrice: 5, limitPrice: null });
  });

  it('bar builder folds ticks into 1m realtime bars', () => {
    const out: [number, number, boolean][] = [];
    const push = createBarBuilder((b, isNew) => out.push([b.t, b.c, isNew]));
    push({ symbol: 'NQ', t: T0 + 1000, price: 10, size: 1, quality: 'realtime' });
    push({ symbol: 'NQ', t: T0 + 30_000, price: 12, size: 1, quality: 'realtime' });
    push({ symbol: 'NQ', t: T0 + 61_000, price: 11, size: 1, quality: 'realtime' });
    push({ symbol: 'NQ', t: T0 + 5_000, price: 99, size: 1, quality: 'realtime' }); // late, ignored
    expect(out).toEqual([
      [T0, 10, true],
      [T0, 12, false],
      [T0 + 60_000, 11, true],
    ]);
  });
});

describe('registry', () => {
  it('lists brokers and builds adapters', async () => {
    expect(BROKERS.map((b) => b.id)).toEqual(['paper', 'projectx', 'tradovate', 'rithmic']);
    expect(createBroker({ id: 'tradovate' })).toBeInstanceOf(TradovateAdapter);
    await expect(new TradovateAdapter().getAccounts()).rejects.toMatchObject({ code: 'NOT_IMPLEMENTED' });
  });
  it('env config keeps the network off unless explicitly enabled', () => {
    expect(projectXConfigFromEnv({}).networkEnabled).toBe(false);
    expect(projectXConfigFromEnv({ KZ_BROKER_NETWORK: 'true' }).networkEnabled).toBe(false);
    expect(projectXConfigFromEnv({ KZ_BROKER_NETWORK: '1' }).networkEnabled).toBe(true);
  });
});
