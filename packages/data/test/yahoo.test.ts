import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseYahooChart, YahooError, YahooProvider, yahooChartUrl } from '../src/yahoo';
import { DAY } from '../src/time';

const load = (f: string) => JSON.parse(readFileSync(fileURLToPath(new URL(`./samples/${f}`, import.meta.url)), 'utf8'));

describe('parseYahooChart', () => {
  it('parses QQQ 1m with nulls, pre/regular sessions and a duplicate final point', () => {
    const p = parseYahooChart(load('yahoo-qqq-1m.json'), { quality: 'realtime' });
    expect(p.symbol).toBe('QQQ');
    expect(p.bars.length).toBe(9); // 10 minutes, one null
    expect(p.bars.every((b) => b.t % 60_000 === 0 && b.quality === 'realtime')).toBe(true);
    const ts = p.bars.map((b) => b.t);
    expect(new Set(ts).size).toBe(ts.length);
    expect(p.sessions.get(Date.UTC(2026, 11, 4, 14, 25))).toBe('pre');
    expect(p.sessions.get(Date.UTC(2026, 11, 4, 14, 30))).toBe('regular');
    const last = p.bars[p.bars.length - 1];
    expect(last.t).toBe(Date.UTC(2026, 11, 4, 14, 34));
    expect(last.h).toBeGreaterThanOrEqual(last.c);
  });
  it('drops the forming bar when asked', () => {
    const p = parseYahooChart(load('yahoo-qqq-1m.json'), { quality: 'realtime', dropPartialAt: Date.UTC(2026, 11, 4, 14, 34, 40) });
    expect(p.bars[p.bars.length - 1].t).toBe(Date.UTC(2026, 11, 4, 14, 33));
  });
  it('parses NQ=F with array-style tradingPeriods', () => {
    const p = parseYahooChart(load('yahoo-nq-1m.json'), { quality: 'delayed' });
    expect(p.bars.length).toBe(10);
    expect(p.bars[0]).toMatchObject({ t: Date.UTC(2026, 11, 4, 14, 15), o: 21094, quality: 'delayed' });
  });
  it('throws YahooError on error bodies and garbage', () => {
    expect(() => parseYahooChart(load('yahoo-error.json'), { quality: 'delayed' })).toThrow(YahooError);
    expect(() => parseYahooChart({}, { quality: 'delayed' })).toThrow(/missing chart/);
  });
});

describe('YahooProvider', () => {
  it('builds period URLs', () => {
    expect(yahooChartUrl('query1.finance.yahoo.com', 'NQ=F', '1m', 1_000, 61_000, true)).toBe(
      'https://query1.finance.yahoo.com/v8/finance/chart/NQ%3DF?interval=1m&period1=1&period2=61&includePrePost=true&events=history',
    );
  });
  it('falls back to the second host and chunks long 1m ranges', async () => {
    const calls: string[] = [];
    const body = load('yahoo-nq-1m.json');
    const fetch = async (url: string) => {
      calls.push(url);
      if (url.includes('query1')) return { ok: false, status: 429, json: async () => ({}) };
      return { ok: true, status: 200, json: async () => body };
    };
    const p = new YahooProvider({ fetch });
    const from = Date.UTC(2026, 11, 4, 14, 0) - 10 * DAY;
    const bars = await p.getBars('NQ=F', '1m', from, Date.UTC(2026, 11, 4, 15, 0));
    expect(bars.length).toBe(10);
    expect(calls.filter((u) => u.includes('query2')).length).toBe(2); // 10 days → two 7-day chunks
    expect(bars[0].quality).toBe('delayed');
  });
  it('marks proxies realtime', async () => {
    const body = load('yahoo-qqq-1m.json');
    const p = new YahooProvider({ fetch: async () => ({ ok: true, status: 200, json: async () => body }) });
    const bars = await p.getBars('QQQ', '1m', Date.UTC(2026, 11, 4), Date.UTC(2026, 11, 5));
    expect(bars[0].quality).toBe('realtime');
  });
  it('throws after all hosts fail', async () => {
    const p = new YahooProvider({ fetch: async () => ({ ok: false, status: 500, json: async () => ({}) }) });
    await expect(p.getBars('ES=F', '1m', 0, 60_000)).rejects.toThrow(/HTTP 500/);
  });
});

describe('fixtures/yahoo-sample-chart.json (Agent A)', () => {
  it('parses when present', async () => {
    const { existsSync } = await import('node:fs');
    const p = fileURLToPath(new URL('../../../fixtures/yahoo-sample-chart.json', import.meta.url));
    if (!existsSync(p)) return;
    const parsed = parseYahooChart(JSON.parse(readFileSync(p, 'utf8')), { quality: 'delayed' });
    expect(parsed.bars.length).toBeGreaterThan(0);
    expect(parsed.bars.every((b) => b.h >= b.l && b.t % 60_000 === 0)).toBe(true);
  });
});
