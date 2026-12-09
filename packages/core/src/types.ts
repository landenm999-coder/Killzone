/**
 * Shared contracts for Killzone. Every package and the web app import from here.
 * Rule: never change the meaning of an existing field. Add new fields as optional.
 * All timestamps are epoch milliseconds, UTC. Prices are plain numbers in instrument points.
 */

/* ───────────────────────── Instruments & data ───────────────────────── */

/** Futures roots the engine trades. Micros share price with their parent. */
export type Root = 'NQ' | 'ES';
export type TradeSymbol = 'NQ' | 'MNQ' | 'ES' | 'MES';
/** Free real-time proxies used to synthesise futures prices. */
export type ProxySymbol = 'QQQ' | 'SPY';
/** Raw feed symbols (Yahoo style for futures). */
export type FeedSymbol = 'NQ=F' | 'ES=F' | ProxySymbol;

export interface InstrumentSpec {
  symbol: TradeSymbol;
  root: Root;
  /** Minimum price increment in points. */
  tick: number;
  /** Dollars per 1.0 point per contract (NQ 20, MNQ 2, ES 50, MES 5). */
  pointValue: number;
  proxy: ProxySymbol;
  /** Yahoo continuous-contract symbol. */
  feed: 'NQ=F' | 'ES=F';
  name: string;
}

export type Timeframe = '1m' | '5m' | '15m' | '1h' | '4h' | '1d';

/**
 * realtime: true live prints. synthetic: proxy × ratio. delayed: exchange data ~10 min late.
 * replay: recorded or generated data (tests, backtests, demo mode).
 */
export type DataQuality = 'realtime' | 'synthetic' | 'delayed' | 'replay';

export interface Bar {
  /** Bar open time, epoch ms UTC. */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export interface QualifiedBar extends Bar {
  quality: DataQuality;
}

export interface Tick {
  symbol: FeedSymbol | TradeSymbol;
  t: number;
  price: number;
  size?: number;
  quality: DataQuality;
}

export type Unsubscribe = () => void;

export interface MarketDataProvider {
  id: string;
  quality: DataQuality;
  /** Bars in [from, to) for a symbol, oldest first. */
  getBars(symbol: FeedSymbol, tf: Timeframe, from: number, to: number): Promise<QualifiedBar[]>;
  /** Optional live stream (browser Finnhub, later broker feeds). */
  subscribe?(symbols: FeedSymbol[], onTick: (tick: Tick) => void): Unsubscribe;
}

/* ───────────────────────── Sessions & levels ───────────────────────── */

export type SessionName = 'asia' | 'london' | 'nyPre' | 'nyAM' | 'nyLunch' | 'nyPM';

export interface SessionWindow {
  name: SessionName;
  label: string;
  /** "HH:MM" in America/New_York. end may be earlier than start (crosses midnight). */
  start: string;
  end: string;
  /** Killzones are the windows where setups are scored higher / allowed. */
  killzone: boolean;
}

export type LevelKind =
  | 'PDH' | 'PDL' | 'PWH' | 'PWL'
  | 'ASIA_H' | 'ASIA_L' | 'LON_H' | 'LON_L'
  | 'NY_H' | 'NY_L'
  | 'EQH' | 'EQL'
  | 'SWING_H' | 'SWING_L'
  | 'MIDNIGHT_OPEN' | 'NY_OPEN';

/** buy: resting buy stops above price (highs). sell: resting sell stops below price (lows). none: reference prices (opens). */
export type LiquiditySide = 'buy' | 'sell' | 'none';

export interface Level {
  /** Deterministic: `${root}:${kind}:${formedAt}` */
  id: string;
  root: Root;
  kind: LevelKind;
  price: number;
  side: LiquiditySide;
  /** When the level was finalised (session end / swing confirmation). */
  formedAt: number;
  /** For EQH/EQL: the touching swing times. */
  touches?: number[];
  sweptAt?: number;
  sweptBy?: number;
  quality: DataQuality;
}

export interface Swing {
  root: Root;
  tf: Timeframe;
  /** Time of the pivot bar. */
  t: number;
  /** Time at which the pivot became confirmed (right bars closed). */
  confirmedAt: number;
  price: number;
  type: 'H' | 'L';
}

export type Dir = 'bull' | 'bear';

export interface FVG {
  id: string;
  root: Root;
  tf: Timeframe;
  /** Time of the middle (displacement) candle. */
  t: number;
  /** Time the third candle closed (gap confirmed). */
  confirmedAt: number;
  dir: Dir;
  top: number;
  bottom: number;
  /** Consequent encroachment = midpoint. */
  ce: number;
  /** First time price traded into the gap. */
  touchedAt?: number;
  /** Time price closed fully through it. Then it may act as an IFVG with flipped polarity. */
  invertedAt?: number;
}

export interface StructureBreak {
  id: string;
  root: Root;
  tf: Timeframe;
  /** Time of the bar whose close broke structure. */
  t: number;
  dir: Dir;
  kind: 'BOS' | 'MSS';
  /** The swing price that was broken. */
  level: number;
  swingT: number;
  displacement: boolean;
  /** Displacement strength: body / ATR of the breaking leg. */
  strength: number;
}

export interface Sweep {
  id: string;
  root: Root;
  tf: Timeframe;
  t: number;
  level: Level;
  /** buy-side sweep = run above a high (bearish idea). sell-side = run below a low (bullish idea). */
  side: 'buy' | 'sell';
  /** Wick extreme beyond the level. */
  extreme: number;
  /** Time of the close back inside. */
  reclaimedAt: number;
}

export interface SmtDivergence {
  t: number;
  dir: Dir;
  /** The root that made the new extreme. */
  leader: Root;
  /** The root that failed to. */
  laggard: Root;
  note: string;
}

export type Bias = 'bull' | 'bear' | 'neutral';

/* ───────────────────────── Setups & alerts ───────────────────────── */

export type SetupStage =
  | 'swept'
  | 'shifted'
  | 'armed'
  | 'triggered'
  | 'won'
  | 'lost'
  | 'invalidated'
  | 'expired';

export const ACTIVE_STAGES: readonly SetupStage[] = ['swept', 'shifted', 'armed', 'triggered'];

export type EntryZoneKind = 'FVG' | 'IFVG' | 'BOS_RETEST';

export interface SetupTarget {
  price: number;
  label: string;
  levelId?: string;
}

export interface ScoreItem {
  key: string;
  label: string;
  points: number;
  max: number;
  ok: boolean;
}

export interface SetupEvent {
  t: number;
  stage: SetupStage;
  note: string;
  price?: number;
}

export interface Setup {
  /** hash(root, direction, sweep.level.id, sweep.t) — stable across re-runs. */
  id: string;
  root: Root;
  /** Entry timeframe. */
  tf: Timeframe;
  direction: 'long' | 'short';
  stage: SetupStage;
  createdAt: number;
  updatedAt: number;
  sweep: Sweep;
  shift?: StructureBreak;
  entryZone?: { kind: EntryZoneKind; top: number; bottom: number; refId: string };
  entry?: number;
  stop?: number;
  targets: SetupTarget[];
  /** Reward:risk to target 1. */
  rr?: number;
  session: SessionName | null;
  smt: SmtDivergence | null;
  bias: Bias;
  score: number;
  scoreBreakdown: ScoreItem[];
  quality: DataQuality;
  /** Synthetic detection re-checked against real (delayed) futures bars. */
  confirmed?: boolean;
  diverged?: boolean;
  /** Price excursion stats after trigger, in points. */
  mfe?: number;
  mae?: number;
  /** Time of the final outcome (won/lost/invalidated/expired). */
  closedAt?: number;
  events: SetupEvent[];
}

export type AlertKind = 'sweep' | 'shift' | 'armed' | 'trigger' | 'outcome' | 'invalidated' | 'level' | 'risk' | 'system';

export interface Alert {
  id: string;
  setupId?: string;
  kind: AlertKind;
  t: number;
  root?: Root;
  title: string;
  body: string;
  price?: number;
  quality: DataQuality;
  readAt?: number;
}

/* ───────────────────────── Engine ───────────────────────── */

export type EntryMode = 'edge' | 'ce';

export interface EngineConfig {
  sessions: SessionWindow[];
  entryTimeframes: Timeframe[];
  /** Level kinds that can start a setup. */
  sweepableLevels: LevelKind[];
  swingLen: Partial<Record<Timeframe, number>>;
  eqToleranceTicks: number;
  minFvgTicks: number;
  dispBodyAtr: number;
  maxBarsToShift: number;
  maxBarsToTrigger: number;
  entryMode: EntryMode;
  stopPadTicks: number;
  minRR: number;
  /** Only allow setups whose sweep happens inside a killzone. */
  killzoneOnly: boolean;
  /** Require SMT divergence for a setup to arm. */
  requireSmt: boolean;
  /** Require HTF bias alignment for a setup to arm. */
  requireBias: boolean;
  /** Expire armed setups when the killzone they formed in ends. */
  expireAtKillzoneEnd: boolean;
}

export interface EngineInput {
  /** 1m bars per root, oldest first, covering at least the lookback the engine needs (≈ 2 weeks for PWH/PWL). */
  bars: Partial<Record<Root, QualifiedBar[]>>;
  config: EngineConfig;
  /** Evaluate as of this time (bars after it are ignored). Defaults to the last bar's close. */
  asOf?: number;
}

export interface EngineSnapshot {
  asOf: number;
  levels: Level[];
  swings: Swing[];
  fvgs: FVG[];
  breaks: StructureBreak[];
  sweeps: Sweep[];
  smt: SmtDivergence[];
  bias: Partial<Record<Root, Bias>>;
  /** Current session at asOf, if any. */
  session: SessionName | null;
  setups: Setup[];
}

/* ───────────────────────── Journal ───────────────────────── */

export type TradeSource = 'manual' | 'screenshot' | 'csv' | 'broker' | 'setup';

export interface Trade {
  id: string;
  accountId?: string;
  /** YYYY-MM-DD, trader's local trading date. */
  date: string;
  /** HH:MM local. */
  time?: string;
  exitTime?: string;
  symbol: string;
  side: 'Long' | 'Short';
  qty: number;
  entry: number;
  exit: number;
  stop?: number;
  fees?: number;
  /** Dollars per point per contract. */
  mult: number;
  setupId?: string;
  setupTag?: string;
  mistakes: string[];
  rating?: number;
  notes?: string;
  /** Storage paths of screenshots. */
  imgs?: string[];
  source: TradeSource;
  createdAt?: number;
  updatedAt?: number;
}

export interface JournalDay {
  date: string;
  plan: string;
  review: string;
  mood: string[];
}

/* ───────────────────────── Accounts, risk, broker ───────────────────────── */

export type AccountKind = 'paper' | 'evaluation' | 'funded';
export type BrokerId = 'none' | 'paper' | 'projectx' | 'tradovate' | 'rithmic';

export interface RiskRules {
  preset: string;
  /** Max loss in one trading day (positive dollars). */
  dailyLossLimit?: number;
  /** Max drawdown from peak (positive dollars). */
  maxDrawdown?: number;
  drawdownMode: 'none' | 'static' | 'trailing-eod' | 'trailing-intraday';
  /** Trailing drawdown stops trailing once balance reaches start + this. */
  drawdownLockAt?: number;
  profitTarget?: number;
  /** Best day must be ≤ this % of total profit. */
  consistencyPct?: number;
  maxContracts?: number;
  /** Trading must be flat by this ET time, "HH:MM". */
  flatBy?: string;
}

export interface Account {
  id: string;
  name: string;
  kind: AccountKind;
  broker: BrokerId;
  firm?: string;
  startBalance: number;
  rules: RiskRules;
}

export interface RiskStatus {
  balance: number;
  dayPnl: number;
  peakBalance: number;
  drawdownFloor?: number;
  dailyLossRemaining?: number;
  drawdownRemaining?: number;
  profitToTarget?: number;
  consistencyOk?: boolean;
  breaches: { rule: keyof RiskRules | string; message: string; severity: 'warn' | 'breach' }[];
}

export interface Position {
  symbol: TradeSymbol;
  qty: number;
  avgPrice: number;
  side: 'Long' | 'Short';
}

export interface Fill {
  id: string;
  symbol: TradeSymbol;
  side: 'Buy' | 'Sell';
  qty: number;
  price: number;
  t: number;
  fee?: number;
}

export interface OrderRequest {
  symbol: TradeSymbol;
  side: 'Buy' | 'Sell';
  qty: number;
  type: 'market' | 'limit' | 'stop';
  price?: number;
  bracket?: { stop: number; target: number };
  /** Must be true; set only by an explicit user confirmation in the UI. */
  userConfirmed: true;
}

export interface BrokerAdapter {
  id: BrokerId;
  label: string;
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  getAccounts(): Promise<{ id: string; name: string; balance: number }[]>;
  getPositions(accountId: string): Promise<Position[]>;
  getFills(accountId: string, since: number): Promise<Fill[]>;
  /** Optional real-time futures data once funded. */
  marketData?: MarketDataProvider;
  /** Disabled unless settings.ui.orderEntry is on. Never called by automation. */
  placeOrder?(accountId: string, order: OrderRequest): Promise<{ orderId: string }>;
}

/* ───────────────────────── Settings ───────────────────────── */

export interface NotificationSettings {
  push: boolean;
  sound: boolean;
  /** Which alert kinds notify. */
  kinds: AlertKind[];
  /** Minimum setup score that notifies. */
  minScore: number;
  /** "HH:MM"-"HH:MM" local; no push inside this window. */
  quietHours?: { start: string; end: string };
}

export interface DataSettings {
  finnhubKey?: string;
  /** Show the synthetic badge explanation once. */
  acknowledgedSynthetic?: boolean;
}

export interface UserSettings {
  engine: EngineConfig;
  notifications: NotificationSettings;
  data: DataSettings;
  ui: { theme: 'dark' | 'light' | 'system'; defaultRoot: Root; orderEntry: boolean; timezone: string };
  activeAccountId?: string;
}
