/**
 * ProjectX real-time hubs (SignalR). The SignalR client (`@microsoft/signalr`) is not installed
 * (no npm install in this build); the hubs are coded against a minimal structural interface and
 * the connection factory is injected. When the dependency is added:
 *
 *   import { HubConnectionBuilder, HttpTransportType } from '@microsoft/signalr';
 *   const factory: HubFactory = (url, token) => new HubConnectionBuilder()
 *     .withUrl(url, { skipNegotiation: true, transport: HttpTransportType.WebSockets, accessTokenFactory: () => token })
 *     .withAutomaticReconnect().build();
 *
 * TODO(verify): hub paths, method names and payload shapes against gateway.docs.projectx.com.
 */
import type { QualifiedBar, Tick, TradeSymbol, Unsubscribe } from '@kz/core';
import { BrokerError } from '../safety';
import type { PxAccount, PxMarketTrade, PxOrder, PxPosition, PxQuote, PxTrade, PxUserEvent } from './types';

/** The subset of @microsoft/signalr HubConnection we use. */
export interface HubConnectionLike {
  start(): Promise<void>;
  stop(): Promise<void>;
  invoke(method: string, ...args: unknown[]): Promise<unknown>;
  on(event: string, handler: (...args: unknown[]) => void): void;
  off(event: string): void;
  onreconnected?(cb: () => void): void;
}
export type HubFactory = (url: string, token: string) => HubConnectionLike;

export interface RealtimeOptions {
  rtcBaseUrl: string;
  token: string;
  factory: HubFactory;
  networkEnabled: boolean;
}

function guard(o: RealtimeOptions) {
  if (!o.networkEnabled) throw new BrokerError('NETWORK_DISABLED', 'ProjectX real-time hubs are disabled.');
  if (!o.token) throw new BrokerError('NOT_CONNECTED', 'No ProjectX token for real-time hubs.');
}

/** User hub: account, order, position and fill events for one account. Resubscribes on reconnect. */
export async function connectUserHub(o: RealtimeOptions, accountId: number, onEvent: (e: PxUserEvent) => void): Promise<Unsubscribe> {
  guard(o);
  const hub = o.factory(`${o.rtcBaseUrl}/hubs/user?access_token=${encodeURIComponent(o.token)}`, o.token);
  hub.on('GatewayUserAccount', (d) => onEvent({ kind: 'account', data: unwrap<PxAccount>(d) }));
  hub.on('GatewayUserOrder', (d) => onEvent({ kind: 'order', data: unwrap<PxOrder>(d) }));
  hub.on('GatewayUserPosition', (d) => onEvent({ kind: 'position', data: unwrap<PxPosition>(d) }));
  hub.on('GatewayUserTrade', (d) => onEvent({ kind: 'trade', data: unwrap<PxTrade>(d) }));
  const subscribe = async () => {
    await hub.invoke('SubscribeAccounts');
    await hub.invoke('SubscribeOrders', accountId);
    await hub.invoke('SubscribePositions', accountId);
    await hub.invoke('SubscribeTrades', accountId);
  };
  await hub.start();
  await subscribe();
  hub.onreconnected?.(() => void subscribe());
  return () => {
    for (const e of ['GatewayUserAccount', 'GatewayUserOrder', 'GatewayUserPosition', 'GatewayUserTrade']) hub.off(e);
    void hub.stop();
  };
}

/** Some payloads arrive wrapped as { data } — accept both. TODO(verify) */
function unwrap<T>(d: unknown): T {
  return (d && typeof d === 'object' && 'data' in (d as object) ? (d as { data: T }).data : d) as T;
}

/**
 * Market hub → realtime ticks and a live 1m bar builder, shaped like the app's data layer so
 * a funded feed replaces synthetic bars without touching the desk (SPEC §2).
 */
export async function connectMarketHub(
  o: RealtimeOptions,
  contracts: { contractId: string; symbol: TradeSymbol }[],
  onTick: (tick: Tick) => void,
): Promise<Unsubscribe> {
  guard(o);
  const hub = o.factory(`${o.rtcBaseUrl}/hubs/market?access_token=${encodeURIComponent(o.token)}`, o.token);
  const symOf = new Map(contracts.map((c) => [c.contractId, c.symbol]));
  hub.on('GatewayTrade', (contractId, data) => {
    const symbol = symOf.get(String(contractId));
    if (!symbol) return;
    const list = (Array.isArray(data) ? data : [data]) as PxMarketTrade[];
    for (const tr of list) onTick({ symbol, t: Date.parse(tr.timestamp), price: tr.price, size: tr.volume, quality: 'realtime' });
  });
  hub.on('GatewayQuote', (contractId, q) => {
    const symbol = symOf.get(String(contractId));
    const quote = q as PxQuote | undefined;
    if (!symbol || !quote?.lastPrice) return;
    // Quotes carry lastPrice; trades are the primary source. Size 0 marks a quote-derived tick.
    onTick({ symbol, t: Date.parse(quote.timestamp ?? quote.lastUpdated), price: quote.lastPrice, size: 0, quality: 'realtime' });
  });
  const subscribe = async () => {
    for (const c of contracts) {
      await hub.invoke('SubscribeContractTrades', c.contractId);
      await hub.invoke('SubscribeContractQuotes', c.contractId);
    }
  };
  await hub.start();
  await subscribe();
  hub.onreconnected?.(() => void subscribe());
  return () => {
    hub.off('GatewayTrade');
    hub.off('GatewayQuote');
    void hub.stop();
  };
}

/** Fold ticks into 1m bars (same t = replace last bar), quality 'realtime'. Pure, testable. */
export function createBarBuilder(onBar: (bar: QualifiedBar, isNew: boolean) => void) {
  let cur: QualifiedBar | null = null;
  return (tick: Tick) => {
    const t = Math.floor(tick.t / 60_000) * 60_000;
    const v = tick.size ?? 0;
    if (!cur || t > cur.t) {
      cur = { t, o: tick.price, h: tick.price, l: tick.price, c: tick.price, v, quality: 'realtime' };
      onBar({ ...cur }, true);
    } else if (t === cur.t) {
      cur.h = Math.max(cur.h, tick.price);
      cur.l = Math.min(cur.l, tick.price);
      cur.c = tick.price;
      cur.v += v;
      onBar({ ...cur }, false);
    }
    // Ticks older than the current bar are ignored (late prints).
  };
}
