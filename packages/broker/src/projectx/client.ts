/**
 * ProjectX Gateway REST client. Every request goes through `post()`, which refuses to touch
 * the network unless `networkEnabled` is true (default false). Server-side only: the API key
 * and token must never reach the browser.
 */
import { BrokerError } from '../safety';
import type {
  PxAccountSearchResponse,
  PxCancelOrderRequest,
  PxContractSearchResponse,
  PxEnvelope,
  PxLoginResponse,
  PxOrderSearchResponse,
  PxPlaceOrderRequest,
  PxPlaceOrderResponse,
  PxPositionSearchResponse,
  PxRetrieveBarsRequest,
  PxRetrieveBarsResponse,
  PxTradeSearchRequest,
  PxTradeSearchResponse,
  PxValidateResponse,
} from './types';

/** Gateway hosts per firm. TODO(verify): confirm each firm's hostnames in its API docs. */
export const PROJECTX_ENDPOINTS = {
  topstepx: { label: 'TopstepX', api: 'https://api.topstepx.com', rtc: 'https://rtc.topstepx.com' },
  demo: { label: 'ProjectX demo', api: 'https://gateway-api-demo.s2f.projectx.com', rtc: 'https://gateway-rtc-demo.s2f.projectx.com' },
} as const;
export type ProjectXEnv = keyof typeof PROJECTX_ENDPOINTS;

export interface ProjectXConfig {
  /** Firm environment, or explicit hosts for another ProjectX-based firm. */
  env?: ProjectXEnv;
  apiBaseUrl?: string;
  rtcBaseUrl?: string;
  /** ProjectX username (the firm login). Env: PROJECTX_USERNAME */
  userName: string;
  /** API key from the firm's platform settings (paid add-on on some firms). Env: PROJECTX_API_KEY */
  apiKey: string;
  /** Master switch. Off by default; nothing leaves the process while false. Env: KZ_BROKER_NETWORK=1 */
  networkEnabled?: boolean;
  /** Inject fetch (tests, or a server runtime). */
  fetch?: typeof fetch;
  /** Use live (funded) market data subscription instead of the sim one. */
  live?: boolean;
}

export class ProjectXClient {
  private token: string | null = null;
  readonly api: string;
  readonly rtc: string;

  constructor(private cfg: ProjectXConfig) {
    const env = PROJECTX_ENDPOINTS[cfg.env ?? 'topstepx'];
    this.api = (cfg.apiBaseUrl ?? env.api).replace(/\/$/, '');
    this.rtc = (cfg.rtcBaseUrl ?? env.rtc).replace(/\/$/, '');
  }

  get networkEnabled() {
    return this.cfg.networkEnabled === true;
  }
  get accessToken() {
    return this.token;
  }
  get live() {
    return this.cfg.live === true;
  }

  private async post<T extends PxEnvelope>(path: string, body: unknown, auth = true): Promise<T> {
    if (!this.networkEnabled) {
      throw new BrokerError('NETWORK_DISABLED', `ProjectX network access is disabled (tried ${path}). Set KZ_BROKER_NETWORK=1 on the server to enable.`);
    }
    if (auth && !this.token) throw new BrokerError('NOT_CONNECTED', 'Not logged in to ProjectX. Call connect() first.');
    const f = this.cfg.fetch ?? globalThis.fetch;
    const res = await f(`${this.api}${path}`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'text/plain', // TODO(verify): docs examples send accept: text/plain
        ...(auth ? { authorization: `Bearer ${this.token}` } : {}),
      },
      body: JSON.stringify(body),
    });
    if (res.status === 401) {
      this.token = null;
      throw new BrokerError('AUTH_FAILED', 'ProjectX rejected the token (401). Reconnect.');
    }
    if (!res.ok) throw new BrokerError('API_ERROR', `ProjectX ${path} → HTTP ${res.status}`);
    const json = (await res.json()) as T;
    if (!json.success || json.errorCode !== 0) {
      throw new BrokerError('API_ERROR', `ProjectX ${path} error ${json.errorCode}: ${json.errorMessage ?? 'unknown'}`);
    }
    return json;
  }

  async login(): Promise<string> {
    if (!this.cfg.userName || !this.cfg.apiKey) throw new BrokerError('AUTH_FAILED', 'ProjectX username and API key are required.');
    const r = await this.post<PxLoginResponse>('/api/Auth/loginKey', { userName: this.cfg.userName, apiKey: this.cfg.apiKey }, false);
    if (!r.token) throw new BrokerError('AUTH_FAILED', 'ProjectX login returned no token.');
    this.token = r.token;
    return r.token;
  }

  /** Refresh the session token (call before ~24h expiry). */
  async validate(): Promise<string> {
    const r = await this.post<PxValidateResponse>('/api/Auth/validate', {});
    if (r.newToken) this.token = r.newToken;
    return this.token!;
  }

  logout() {
    this.token = null;
  }

  searchAccounts(onlyActiveAccounts = true) {
    return this.post<PxAccountSearchResponse>('/api/Account/search', { onlyActiveAccounts });
  }
  searchContracts(searchText: string) {
    return this.post<PxContractSearchResponse>('/api/Contract/search', { searchText, live: this.live });
  }
  retrieveBars(req: Omit<PxRetrieveBarsRequest, 'live'>) {
    return this.post<PxRetrieveBarsResponse>('/api/History/retrieveBars', { ...req, live: this.live });
  }
  searchOpenPositions(accountId: number) {
    return this.post<PxPositionSearchResponse>('/api/Position/searchOpen', { accountId });
  }
  searchTrades(req: PxTradeSearchRequest) {
    return this.post<PxTradeSearchResponse>('/api/Trade/search', req);
  }
  searchOpenOrders(accountId: number) {
    return this.post<PxOrderSearchResponse>('/api/Order/searchOpen', { accountId });
  }
  /** Raw order call. Do not call directly — use ProjectXAdapter.placeOrder, which enforces the safety gate. */
  placeOrderRaw(req: PxPlaceOrderRequest) {
    return this.post<PxPlaceOrderResponse>('/api/Order/place', req);
  }
  cancelOrder(req: PxCancelOrderRequest) {
    return this.post<PxEnvelope>('/api/Order/cancel', req);
  }
  closePosition(accountId: number, contractId: string) {
    return this.post<PxEnvelope>('/api/Position/closeContract', { accountId, contractId });
  }
}
