/**
 * ProjectX Gateway API shapes (TopstepX and other prop firms built on ProjectX).
 *
 * Written from the public docs (gateway.docs.projectx.com) as known at the time of writing; the
 * build machine had no network. Every shape is marked TODO(verify) where the exact field name or
 * enum value was not certain. All endpoints are POST with JSON bodies and a Bearer token.
 */

/** Common envelope on every Gateway response. */
export interface PxEnvelope {
  success: boolean;
  /** 0 = success. */
  errorCode: number;
  errorMessage: string | null;
}

/* ── Auth ─────────────────────────────────────────────── */

/** POST /api/Auth/loginKey */
export interface PxLoginKeyRequest {
  userName: string;
  apiKey: string;
}
export interface PxLoginResponse extends PxEnvelope {
  token: string | null;
}
/** POST /api/Auth/validate — refreshes a token (tokens last ~24h). TODO(verify) lifetime. */
export interface PxValidateResponse extends PxEnvelope {
  newToken: string | null;
}

/* ── Accounts ─────────────────────────────────────────── */

/** POST /api/Account/search */
export interface PxAccountSearchRequest {
  onlyActiveAccounts: boolean;
}
export interface PxAccount {
  id: number;
  name: string;
  balance: number;
  canTrade: boolean;
  isVisible: boolean;
  /** true for evaluation / practice accounts. TODO(verify) */
  simulated?: boolean;
}
export interface PxAccountSearchResponse extends PxEnvelope {
  accounts: PxAccount[];
}

/* ── Contracts ────────────────────────────────────────── */

/** POST /api/Contract/search */
export interface PxContractSearchRequest {
  searchText: string;
  /** false = use the simulated/evaluation data subscription. */
  live: boolean;
}
export interface PxContract {
  /** e.g. "CON.F.US.ENQ.H27" */
  id: string;
  /** e.g. "ENQH7" / "NQH7" TODO(verify) */
  name: string;
  description: string;
  tickSize: number;
  tickValue: number;
  activeContract: boolean;
  /** e.g. "F.US.ENQ" TODO(verify) */
  symbolId?: string;
}
export interface PxContractSearchResponse extends PxEnvelope {
  contracts: PxContract[];
}

/* ── History ──────────────────────────────────────────── */

/** 1 Second, 2 Minute, 3 Hour, 4 Day, 5 Week, 6 Month. TODO(verify) */
export enum PxBarUnit {
  Second = 1,
  Minute = 2,
  Hour = 3,
  Day = 4,
  Week = 5,
  Month = 6,
}
/** POST /api/History/retrieveBars */
export interface PxRetrieveBarsRequest {
  contractId: string;
  live: boolean;
  /** ISO-8601 */
  startTime: string;
  endTime: string;
  unit: PxBarUnit;
  unitNumber: number;
  limit: number;
  includePartialBar: boolean;
}
export interface PxBar {
  /** ISO-8601 bar time */
  t: string;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}
export interface PxRetrieveBarsResponse extends PxEnvelope {
  bars: PxBar[];
}

/* ── Orders ───────────────────────────────────────────── */

/** TODO(verify) enum values. */
export enum PxOrderType {
  Limit = 1,
  Market = 2,
  StopLimit = 3,
  Stop = 4,
  TrailingStop = 5,
  JoinBid = 6,
  JoinAsk = 7,
}
/** 0 = Bid (buy), 1 = Ask (sell). */
export enum PxSide {
  Bid = 0,
  Ask = 1,
}
export interface PxBracket {
  /** Distance from the fill in ticks. */
  ticks: number;
  type: PxOrderType;
}
/** POST /api/Order/place */
export interface PxPlaceOrderRequest {
  accountId: number;
  contractId: string;
  type: PxOrderType;
  side: PxSide;
  size: number;
  limitPrice?: number | null;
  stopPrice?: number | null;
  trailPrice?: number | null;
  customTag?: string | null;
  linkedOrderId?: number | null;
  /** Server-side brackets (account must have Auto OCO brackets enabled). TODO(verify) */
  stopLossBracket?: PxBracket | null;
  takeProfitBracket?: PxBracket | null;
}
export interface PxPlaceOrderResponse extends PxEnvelope {
  orderId: number;
}
/** POST /api/Order/search, /api/Order/searchOpen */
export interface PxOrder {
  id: number;
  accountId: number;
  contractId: string;
  creationTimestamp: string;
  updateTimestamp?: string;
  /** TODO(verify): 0 None, 1 Open, 2 Filled, 3 Cancelled, 4 Expired, 5 Rejected, 6 Pending */
  status: number;
  type: PxOrderType;
  side: PxSide;
  size: number;
  limitPrice?: number | null;
  stopPrice?: number | null;
  fillVolume?: number;
  filledPrice?: number | null;
  customTag?: string | null;
}
export interface PxOrderSearchResponse extends PxEnvelope {
  orders: PxOrder[];
}
/** POST /api/Order/cancel */
export interface PxCancelOrderRequest {
  accountId: number;
  orderId: number;
}

/* ── Positions ────────────────────────────────────────── */

/** 1 = Long, 2 = Short. TODO(verify) */
export enum PxPositionType {
  Long = 1,
  Short = 2,
}
/** POST /api/Position/searchOpen */
export interface PxPosition {
  id: number;
  accountId: number;
  contractId: string;
  creationTimestamp: string;
  type: PxPositionType;
  size: number;
  averagePrice: number;
}
export interface PxPositionSearchResponse extends PxEnvelope {
  positions: PxPosition[];
}

/* ── Trades (fills) ───────────────────────────────────── */

/** POST /api/Trade/search */
export interface PxTradeSearchRequest {
  accountId: number;
  startTimestamp: string;
  endTimestamp?: string;
}
export interface PxTrade {
  id: number;
  accountId: number;
  contractId: string;
  creationTimestamp: string;
  price: number;
  /** null on the opening half-turn. */
  profitAndLoss: number | null;
  fees: number;
  side: PxSide;
  size: number;
  voided: boolean;
  orderId: number;
}
export interface PxTradeSearchResponse extends PxEnvelope {
  trades: PxTrade[];
}

/* ── Real-time (SignalR) ──────────────────────────────── */

/**
 * User hub: {rtc}/hubs/user?access_token=TOKEN
 *   invoke: SubscribeAccounts(), SubscribeOrders(accountId), SubscribePositions(accountId), SubscribeTrades(accountId)
 *   events: GatewayUserAccount, GatewayUserOrder, GatewayUserPosition, GatewayUserTrade
 * Market hub: {rtc}/hubs/market?access_token=TOKEN
 *   invoke: SubscribeContractQuotes(contractId), SubscribeContractTrades(contractId), SubscribeContractMarketDepth(contractId)
 *   events: GatewayQuote(contractId, quote), GatewayTrade(contractId, trades[]), GatewayDepth(contractId, depth[])
 * TODO(verify): event payload shapes and whether market events pass (contractId, data) or data only.
 */
export interface PxQuote {
  symbol: string;
  lastPrice: number;
  bestBid: number;
  bestAsk: number;
  change?: number;
  volume?: number;
  lastUpdated: string;
  timestamp?: string;
}
export interface PxMarketTrade {
  symbolId?: string;
  price: number;
  timestamp: string;
  /** 0 buy aggressor, 1 sell. TODO(verify) */
  type: number;
  volume: number;
}

export type PxUserEvent =
  | { kind: 'account'; data: PxAccount }
  | { kind: 'order'; data: PxOrder }
  | { kind: 'position'; data: PxPosition }
  | { kind: 'trade'; data: PxTrade };
