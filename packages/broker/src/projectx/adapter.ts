/**
 * ProjectX BrokerAdapter (TopstepX and other ProjectX-based firms).
 *
 * Status: skeleton, typed against the public docs, DISABLED by default. Every network call
 * goes through ProjectXClient, which throws NETWORK_DISABLED unless networkEnabled is true.
 * placeOrder additionally requires settings.ui.orderEntry and `userConfirmed: true`.
 */
import type { BrokerAdapter, Fill, MarketDataProvider, OrderRequest, Position, QualifiedBar, TradeSymbol } from '@kz/core';
import { fillsToTrades } from '../journal';
import { TICK_SIZE } from '../pnl';
import { assertOrderAllowed, BrokerError, type OrderGateContext } from '../safety';
import { ProjectXClient, type ProjectXConfig } from './client';
import { connectMarketHub, connectUserHub, type HubFactory } from './realtime';
import { PxBarUnit, PxOrderType, PxPositionType, PxSide, type PxContract, type PxPlaceOrderRequest, type PxTrade } from './types';

/** ProjectX symbol codes inside contract ids ("CON.F.US.ENQ.H27"). TODO(verify) */
export const PX_SYMBOL_CODES: Record<TradeSymbol, string> = { NQ: 'ENQ', MNQ: 'MNQ', ES: 'EP', MES: 'MES' };

export function contractToSymbol(contractId: string): TradeSymbol | null {
  const code = contractId.split('.')[3];
  for (const [sym, c] of Object.entries(PX_SYMBOL_CODES)) if (c === code) return sym as TradeSymbol;
  return null;
}

export function pxTradeToFill(t: PxTrade): Fill | null {
  const symbol = contractToSymbol(t.contractId);
  if (!symbol || t.voided) return null;
  return {
    id: `px:${t.id}`,
    symbol,
    side: t.side === PxSide.Bid ? 'Buy' : 'Sell',
    qty: t.size,
    price: t.price,
    t: Date.parse(t.creationTimestamp),
    fee: t.fees,
  };
}

/** Absolute bracket prices → tick distances from a reference price. */
export function bracketTicks(order: OrderRequest, refPrice: number, tick: number) {
  if (!order.bracket) return {};
  const sl = Math.round(Math.abs(refPrice - order.bracket.stop) / tick);
  const tp = Math.round(Math.abs(order.bracket.target - refPrice) / tick);
  if (sl < 1 || tp < 1) throw new BrokerError('BAD_REQUEST', 'Bracket stop/target must be at least one tick from the entry.');
  return {
    stopLossBracket: { ticks: sl, type: PxOrderType.Stop },
    takeProfitBracket: { ticks: tp, type: PxOrderType.Limit },
  };
}

export function toPxOrder(accountId: number, contractId: string, order: OrderRequest, tick: number): PxPlaceOrderRequest {
  const type = order.type === 'market' ? PxOrderType.Market : order.type === 'limit' ? PxOrderType.Limit : PxOrderType.Stop;
  if (order.bracket && order.price === undefined) {
    throw new BrokerError('BAD_REQUEST', 'Brackets need a reference price: pass order.price (the last price for market orders).');
  }
  return {
    accountId,
    contractId,
    type,
    side: order.side === 'Buy' ? PxSide.Bid : PxSide.Ask,
    size: order.qty,
    limitPrice: order.type === 'limit' ? order.price : null,
    stopPrice: order.type === 'stop' ? order.price : null,
    ...(order.bracket ? bracketTicks(order, order.price!, tick) : {}),
  };
}

export interface ProjectXAdapterOptions extends ProjectXConfig, OrderGateContext {
  /** SignalR connection factory (see realtime.ts). Without it, real-time is unavailable. */
  hubFactory?: HubFactory;
}

export class ProjectXAdapter implements BrokerAdapter {
  readonly id = 'projectx' as const;
  readonly label = 'ProjectX (TopstepX)';
  readonly client: ProjectXClient;
  private contracts = new Map<TradeSymbol, PxContract>();

  constructor(private opts: ProjectXAdapterOptions) {
    this.client = new ProjectXClient(opts);
  }

  async connect() {
    await this.client.login();
  }
  async disconnect() {
    this.client.logout();
    this.contracts.clear();
  }

  async getAccounts() {
    const r = await this.client.searchAccounts(true);
    return r.accounts.map((a) => ({ id: String(a.id), name: a.name, balance: a.balance }));
  }

  async getPositions(accountId: string): Promise<Position[]> {
    const r = await this.client.searchOpenPositions(Number(accountId));
    const out: Position[] = [];
    for (const p of r.positions) {
      const symbol = contractToSymbol(p.contractId);
      if (!symbol) continue;
      out.push({ symbol, qty: p.size, avgPrice: p.averagePrice, side: p.type === PxPositionType.Long ? 'Long' : 'Short' });
    }
    return out;
  }

  async getFills(accountId: string, since: number): Promise<Fill[]> {
    const r = await this.client.searchTrades({ accountId: Number(accountId), startTimestamp: new Date(since).toISOString() });
    return r.trades.map(pxTradeToFill).filter((f): f is Fill => f !== null);
  }

  /** Fills since `since` → journal trades (source 'broker'); pass to importTrades(), which dedupes by id. */
  async journalSince(accountId: string, since: number, timezone?: string) {
    return fillsToTrades(await this.getFills(accountId, since), { accountId, timezone });
  }

  async resolveContract(symbol: TradeSymbol): Promise<PxContract> {
    const hit = this.contracts.get(symbol);
    if (hit) return hit;
    const r = await this.client.searchContracts(symbol);
    const code = PX_SYMBOL_CODES[symbol];
    const c = r.contracts.find((x) => x.activeContract && x.id.split('.')[3] === code) ?? r.contracts.find((x) => x.id.split('.')[3] === code);
    if (!c) throw new BrokerError('API_ERROR', `No active ProjectX contract for ${symbol}.`);
    this.contracts.set(symbol, c);
    return c;
  }

  /** Real futures bars once funded: replaces synthetic/delayed for NQ=F / ES=F (SPEC §2). */
  readonly marketData: MarketDataProvider = {
    id: 'projectx',
    quality: 'realtime',
    getBars: async (feed, tf, from, to): Promise<QualifiedBar[]> => {
      const symbol: TradeSymbol | null = feed === 'NQ=F' ? 'NQ' : feed === 'ES=F' ? 'ES' : null;
      if (!symbol) throw new BrokerError('BAD_REQUEST', `ProjectX has no data for ${feed}.`);
      const unit: Record<string, [PxBarUnit, number]> = {
        '1m': [PxBarUnit.Minute, 1],
        '5m': [PxBarUnit.Minute, 5],
        '15m': [PxBarUnit.Minute, 15],
        '1h': [PxBarUnit.Hour, 1],
        '4h': [PxBarUnit.Hour, 4],
        '1d': [PxBarUnit.Day, 1],
      };
      const [u, n] = unit[tf];
      const c = await this.resolveContract(symbol);
      const r = await this.client.retrieveBars({
        contractId: c.id,
        startTime: new Date(from).toISOString(),
        endTime: new Date(to).toISOString(),
        unit: u,
        unitNumber: n,
        limit: 20_000, // TODO(verify) max per request
        includePartialBar: false,
      });
      return r.bars
        .map((b) => ({ t: Date.parse(b.t), o: b.o, h: b.h, l: b.l, c: b.c, v: b.v, quality: 'realtime' as const }))
        .filter((b) => b.t >= from && b.t < to)
        .sort((a, b) => a.t - b.t);
    },
  };

  /** Stream account/order/position/fill events (for live risk + auto-journal). */
  async subscribeUser(accountId: string, onEvent: Parameters<typeof connectUserHub>[2]) {
    if (!this.opts.hubFactory) throw new BrokerError('NOT_IMPLEMENTED', 'Real-time needs @microsoft/signalr (see docs/FUNDED.md).');
    return connectUserHub(
      { rtcBaseUrl: this.client.rtc, token: this.client.accessToken ?? '', factory: this.opts.hubFactory, networkEnabled: this.client.networkEnabled },
      Number(accountId),
      onEvent,
    );
  }

  async subscribeTicks(symbols: TradeSymbol[], onTick: Parameters<typeof connectMarketHub>[2]) {
    if (!this.opts.hubFactory) throw new BrokerError('NOT_IMPLEMENTED', 'Real-time needs @microsoft/signalr (see docs/FUNDED.md).');
    const contracts = await Promise.all(symbols.map(async (symbol) => ({ symbol, contractId: (await this.resolveContract(symbol)).id })));
    return connectMarketHub(
      { rtcBaseUrl: this.client.rtc, token: this.client.accessToken ?? '', factory: this.opts.hubFactory, networkEnabled: this.client.networkEnabled },
      contracts,
      onTick,
    );
  }

  /**
   * Sends one order. Gate order: network flag → order-entry setting → userConfirmed → risk check.
   * Called only from the UI's confirm dialog handler; never from automation, alerts or the scanner.
   */
  async placeOrder(accountId: string, order: OrderRequest): Promise<{ orderId: string }> {
    if (!this.client.networkEnabled) throw new BrokerError('NETWORK_DISABLED', 'ProjectX is not enabled on this server.');
    assertOrderAllowed(order, this.opts);
    const c = await this.resolveContract(order.symbol);
    const req = toPxOrder(Number(accountId), c.id, order, c.tickSize || TICK_SIZE[order.symbol]);
    const r = await this.client.placeOrderRaw(req);
    return { orderId: String(r.orderId) };
  }
}
