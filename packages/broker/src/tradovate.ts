/**
 * Tradovate adapter — interface only (stub). Every method throws NOT_IMPLEMENTED.
 *
 * Reference for the future implementation (public Tradovate API docs, TODO(verify) all):
 *  - REST base: https://demo.tradovateapi.com/v1 (sim) / https://live.tradovateapi.com/v1 (live)
 *  - Auth: POST /auth/accesstokenrequest { name, password, appId, appVersion, cid, sec, deviceId }
 *          → { accessToken, mdAccessToken, expirationTime }; renew: GET /auth/renewaccesstoken
 *  - GET /account/list, GET /cashBalance/getcashbalancesnapshot { accountId }
 *  - GET /position/list, GET /fill/list (or /fill/deps?masterid=orderId), GET /contract/find?name=NQZ6
 *  - POST /order/placeorder { accountSpec, accountId, action: 'Buy'|'Sell', symbol, orderQty, orderType, price?, isAutomated }
 *    `isAutomated` must be false for user-confirmed manual orders (exchange rule).
 *  - POST /order/placeOSO for brackets
 *  - WebSocket: wss://demo.tradovateapi.com/v1/websocket (user/syncrequest for live account events)
 *  - Market data: wss://md.tradovateapi.com/v1/websocket (md/subscribeQuote, md/getChart) — needs a CME data subscription
 * Note: API access requires a Tradovate API add-on, and many prop firms using Tradovate do not
 * allow API keys on evaluation accounts. Check with your firm.
 */
import type { BrokerAdapter, Fill, OrderRequest, Position } from '@kz/core';
import { BrokerError } from './safety';

export interface TradovateConfig {
  env: 'demo' | 'live';
  name: string;
  password: string;
  appId: string;
  appVersion: string;
  cid: number;
  sec: string;
  deviceId: string;
  networkEnabled?: boolean;
}

const nope = (what: string): never => {
  throw new BrokerError('NOT_IMPLEMENTED', `Tradovate ${what} is not implemented yet.`);
};

export class TradovateAdapter implements BrokerAdapter {
  readonly id = 'tradovate' as const;
  readonly label = 'Tradovate';
  constructor(readonly config?: Partial<TradovateConfig>) {}
  async connect(): Promise<void> {
    nope('connect');
  }
  async disconnect(): Promise<void> {}
  async getAccounts(): Promise<{ id: string; name: string; balance: number }[]> {
    return nope('getAccounts');
  }
  async getPositions(_accountId: string): Promise<Position[]> {
    return nope('getPositions');
  }
  async getFills(_accountId: string, _since: number): Promise<Fill[]> {
    return nope('getFills');
  }
  async placeOrder(_accountId: string, _order: OrderRequest): Promise<{ orderId: string }> {
    return nope('placeOrder');
  }
}
