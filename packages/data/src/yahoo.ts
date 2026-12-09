/**
 * Yahoo Finance v8 chart API provider.
 * GET https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=1m&period1=..&period2=..&includePrePost=true
 * Response shape (abridged):
 *   { chart: { result: [{ meta: {...}, timestamp: number[] (sec), indicators: { quote: [{ open, high, low, close, volume }] } }], error: null } }
 * Arrays contain nulls for minutes without trades. Errors come back as { chart: { result: null, error: { code, description } } }.
 */
import type { DataQuality, FeedSymbol, MarketDataProvider, QualifiedBar, Timeframe } from '@kz/core';
import { resampleBars, sortDedupe } from './bars';
import { DAY, MINUTE, TF_MS, floorTo } from './time';

export type MarketSession = 'pre' | 'regular' | 'post';

interface YahooPeriod { start: number; end: number; timezone?: string; gmtoffset?: number }

export interface YahooMeta {
  symbol: string;
  currency?: string;
  exchangeName?: string;
  instrumentType?: string;
  regularMarketPrice?: number;
  regularMarketTime?: number;
  previousClose?: number;
  chartPreviousClose?: number;
  exchangeTimezoneName?: string;
  dataGranularity?: string;
  currentTradingPeriod?: { pre?: YahooPeriod; regular?: YahooPeriod; post?: YahooPeriod };
  tradingPeriods?: unknown;
}

export interface ParsedChart {
  symbol: string;
  meta: YahooMeta;
  bars: QualifiedBar[];
  /** Session per bar t (only for equities when trading periods are present). */
  sessions: Map<number, MarketSession>;
}

export class YahooError extends Error {
  constructor(message: string, readonly code?: string, readonly status?: number) {
    super(message);
    this.name = 'YahooError';
  }
}

export const FUTURES_FEEDS: readonly FeedSymbol[] = ['NQ=F', 'ES=F'];
export function defaultQuality(symbol: FeedSymbol): DataQuality {
  return FUTURES_FEEDS.includes(symbol) ? 'delayed' : 'realtime';
}

type Num = number | null | undefined;

export interface ParseOptions {
  quality: DataQuality;
  /** Bar size in ms used to floor timestamps (default 1m). */
  barMs?: number;
  /** Drop a bar that is still forming at this time (t + barMs > now). */
  dropPartialAt?: number;
}

/** Parse a v8 chart JSON body. Skips null points; merges duplicate points within one bar. */
export function parseYahooChart(json: unknown, opts: ParseOptions): ParsedChart {
  const chart = (json as { chart?: { result?: unknown[] | null; error?: { code?: string; description?: string } | null } })?.chart;
  if (!chart) throw new YahooError('Malformed Yahoo response: missing chart');
  if (chart.error) throw new YahooError(chart.error.description || chart.error.code || 'Yahoo error', chart.error.code);
  const result = chart.result?.[0] as
    | { meta?: YahooMeta; timestamp?: Num[]; indicators?: { quote?: Array<{ open?: Num[]; high?: Num[]; low?: Num[]; close?: Num[]; volume?: Num[] }> } }
    | undefined;
  if (!result) throw new YahooError('Yahoo returned no result');
  const meta: YahooMeta = result.meta ?? { symbol: '' };
  const ts = result.timestamp ?? [];
  const q = result.indicators?.quote?.[0] ?? {};
  const barMs = opts.barMs ?? MINUTE;
  const periods = collectPeriods(meta);
  const byT = new Map<number, QualifiedBar>();
  const sessions = new Map<number, MarketSession>();

  for (let i = 0; i < ts.length; i++) {
    const sec = ts[i];
    const o = q.open?.[i], h = q.high?.[i], l = q.low?.[i], c = q.close?.[i];
    if (sec == null || o == null || h == null || l == null || c == null) continue;
    if (![o, h, l, c].every(Number.isFinite)) continue;
    const t = floorTo(sec * 1000, barMs);
    const v = q.volume?.[i] ?? 0;
    const prev = byT.get(t);
    if (prev) {
      prev.h = Math.max(prev.h, h);
      prev.l = Math.min(prev.l, l);
      prev.c = c;
      prev.v = Math.max(prev.v, v);
    } else {
      byT.set(t, { t, o, h: Math.max(h, o, c), l: Math.min(l, o, c), c, v, quality: opts.quality });
    }
    const s = classify(sec, periods);
    if (s) sessions.set(t, s);
  }

  let bars = [...byT.values()].sort((a, b) => a.t - b.t);
  if (opts.dropPartialAt != null) bars = bars.filter((b) => b.t + barMs <= opts.dropPartialAt!);
  return { symbol: meta.symbol, meta, bars, sessions };
}

function collectPeriods(meta: YahooMeta): Array<{ s: MarketSession; start: number; end: number }> {
  const out: Array<{ s: MarketSession; start: number; end: number }> = [];
  const add = (s: MarketSession, p: unknown) => {
    if (Array.isArray(p)) p.forEach((x) => add(s, x));
    else if (p && typeof p === 'object' && 'start' in p && 'end' in p) {
      const { start, end } = p as YahooPeriod;
      if (Number.isFinite(start) && Number.isFinite(end)) out.push({ s, start, end });
    }
  };
  const tp = meta.tradingPeriods;
  if (tp && typeof tp === 'object' && !Array.isArray(tp)) {
    const o = tp as Record<string, unknown>;
    add('pre', o.pre);
    add('regular', o.regular);
    add('post', o.post);
  } else if (Array.isArray(tp)) {
    add('regular', tp);
  }
  const cur = meta.currentTradingPeriod;
  if (cur) {
    add('pre', cur.pre);
    add('regular', cur.regular);
    add('post', cur.post);
  }
  return out;
}

function classify(sec: number, periods: Array<{ s: MarketSession; start: number; end: number }>): MarketSession | null {
  // Prefer regular when periods overlap.
  let hit: MarketSession | null = null;
  for (const p of periods) {
    if (sec >= p.start && sec < p.end) {
      if (p.s === 'regular') return 'regular';
      hit = p.s;
    }
  }
  return hit;
}

/* ───────────────────────── Provider ───────────────────────── */

type FetchLike = (input: string, init?: { headers?: Record<string, string>; signal?: AbortSignal; cache?: RequestCache }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface YahooProviderOptions {
  fetch?: FetchLike;
  hosts?: string[];
  /** Per request timeout in ms. */
  timeoutMs?: number;
  /** Quality override per symbol. Default: futures delayed, equities realtime. */
  qualityOf?: (s: FeedSymbol) => DataQuality;
  userAgent?: string;
  /** Clock used to drop the forming bar; omit to keep it. */
  now?: () => number;
}

const YAHOO_INTERVAL: Record<Timeframe, { interval: string; base: Timeframe }> = {
  '1m': { interval: '1m', base: '1m' },
  '5m': { interval: '5m', base: '5m' },
  '15m': { interval: '15m', base: '15m' },
  '1h': { interval: '60m', base: '1h' },
  '4h': { interval: '60m', base: '1h' }, // Yahoo has no 4h: fetch 1h and resample.
  '1d': { interval: '1d', base: '1d' },
};

/** Max span per request Yahoo accepts for intraday intervals. */
const MAX_SPAN: Partial<Record<string, number>> = { '1m': 7 * DAY, '5m': 59 * DAY, '15m': 59 * DAY, '60m': 700 * DAY };

export function yahooChartUrl(host: string, symbol: string, interval: string, from: number, to: number, prePost: boolean): string {
  const p1 = Math.floor(from / 1000);
  const p2 = Math.ceil(to / 1000);
  return `https://${host}/v8/finance/chart/${encodeURIComponent(symbol)}?interval=${interval}&period1=${p1}&period2=${p2}&includePrePost=${prePost}&events=history`;
}

export class YahooProvider implements MarketDataProvider {
  readonly id = 'yahoo';
  /** Mixed: futures are delayed, proxies realtime. Per-bar quality is authoritative. */
  readonly quality: DataQuality = 'delayed';
  private readonly f: FetchLike;
  private readonly hosts: string[];
  private readonly timeoutMs: number;
  private readonly qualityOf: (s: FeedSymbol) => DataQuality;
  private readonly ua: string;
  private readonly now?: () => number;

  constructor(opts: YahooProviderOptions = {}) {
    this.f = opts.fetch ?? (globalThis.fetch as unknown as FetchLike);
    this.hosts = opts.hosts ?? ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
    this.timeoutMs = opts.timeoutMs ?? 4000;
    this.qualityOf = opts.qualityOf ?? defaultQuality;
    this.ua = opts.userAgent ?? 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
    this.now = opts.now;
  }

  async getBars(symbol: FeedSymbol, tf: Timeframe, from: number, to: number): Promise<QualifiedBar[]> {
    const { interval, base } = YAHOO_INTERVAL[tf];
    const span = MAX_SPAN[interval] ?? Infinity;
    const quality = this.qualityOf(symbol);
    const prePost = true; // harmless for futures, required for QQQ/SPY extended hours
    const chunks: Array<[number, number]> = [];
    for (let a = from; a < to; a += span) chunks.push([a, Math.min(to, a + span)]);
    const results = await Promise.all(chunks.map(([a, b]) => this.fetchChart(symbol, interval, a, b, prePost)));
    let bars: QualifiedBar[] = [];
    for (const json of results) {
      const parsed = parseYahooChart(json, { quality, barMs: TF_MS[base], dropPartialAt: this.now?.() });
      bars.push(...parsed.bars);
    }
    bars = sortDedupe(bars).filter((b) => b.t >= from && b.t < to);
    return base === tf ? bars : resampleBars(bars, tf);
  }

  /** Raw chart JSON; tries each host in turn. */
  async fetchChart(symbol: string, interval: string, from: number, to: number, prePost: boolean): Promise<unknown> {
    let lastErr: unknown;
    for (const host of this.hosts) {
      const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : undefined;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), this.timeoutMs) : undefined;
      try {
        const res = await this.f(yahooChartUrl(host, symbol, interval, from, to, prePost), {
          headers: { 'User-Agent': this.ua, Accept: 'application/json' },
          signal: ctrl?.signal,
          cache: 'no-store',
        });
        if (!res.ok) {
          // 404 with an error body is a real answer (bad symbol / range); surface it.
          if (res.status === 404 || res.status === 422) {
            const body = await res.json().catch(() => null);
            if (body) return body;
          }
          lastErr = new YahooError(`Yahoo HTTP ${res.status} for ${symbol}`, undefined, res.status);
          continue;
        }
        return await res.json();
      } catch (e) {
        lastErr = e;
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    throw lastErr instanceof Error ? lastErr : new YahooError(`Yahoo request failed for ${symbol}`);
  }
}
