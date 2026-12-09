/**
 * Demo fixtures loader (Agent A writes fixtures/). Tolerant of a few shapes:
 *  manifest.json: { days: [{ file, date?, demo? }] } | [{ file, ... }] | { files: [...] }
 *  day file: { NQ: Bar[], ES: Bar[] } | { bars: { NQ, ES } } | { 'NQ=F': ..., 'ES=F': ... } | { symbols: {...} }
 *  bars: objects {t,o,h,l,c,v} or arrays [t,o,h,l,c,v] (t in ms or s)
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { Bar, Root } from '@kz/core';
import { etToUtc, sortDedupe, tradingDate } from '@kz/data';

export interface DemoMarketPayload {
  label: string;
  replayStart: number;
  replayEnd: number;
  /** Compact bars: [t, o, h, l, c, v]. */
  bars: Record<Root, Array<[number, number, number, number, number, number]>>;
}

async function fixturesDir(): Promise<string | null> {
  for (const p of [path.resolve(process.cwd(), 'fixtures'), path.resolve(process.cwd(), '../../fixtures'), path.resolve(process.cwd(), '../fixtures')]) {
    try {
      await fs.access(path.join(p, 'manifest.json'));
      return p;
    } catch { /* next */ }
  }
  return null;
}

function toBar(x: unknown): Bar | null {
  if (Array.isArray(x) && x.length >= 5) {
    const [t, o, h, l, c, v] = x as number[];
    return { t: t < 1e12 ? t * 1000 : t, o, h, l, c, v: v ?? 0 };
  }
  if (x && typeof x === 'object' && 't' in x) {
    const b = x as Bar;
    return { t: b.t < 1e12 ? b.t * 1000 : b.t, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v ?? 0 };
  }
  return null;
}

function pick(obj: Record<string, unknown>, root: Root): unknown[] | null {
  const keys = root === 'NQ' ? ['NQ', 'NQ=F', 'nq'] : ['ES', 'ES=F', 'es'];
  for (const container of [obj, obj.bars, obj.symbols, obj.data] as unknown[]) {
    if (!container || typeof container !== 'object') continue;
    for (const k of keys) {
      const v = (container as Record<string, unknown>)[k];
      if (Array.isArray(v)) return v;
      if (v && typeof v === 'object' && Array.isArray((v as Record<string, unknown>).bars)) return (v as { bars: unknown[] }).bars;
    }
  }
  return null;
}

export async function loadDemoMarket(): Promise<DemoMarketPayload | null> {
  const dir = await fixturesDir();
  if (!dir) return null;
  const manifest = JSON.parse(await fs.readFile(path.join(dir, 'manifest.json'), 'utf8')) as unknown;
  const entries: Array<Record<string, unknown>> = Array.isArray(manifest)
    ? manifest
    : ((manifest as Record<string, unknown>).days ?? (manifest as Record<string, unknown>).files ?? (manifest as Record<string, unknown>).fixtures ?? []) as Array<Record<string, unknown>>;
  const files = entries.map((e) => (typeof e === 'string' ? e : (e.file ?? e.path) as string | undefined)).filter((f): f is string => !!f);
  const nq: Bar[] = [];
  const es: Bar[] = [];
  for (const f of files) {
    try {
      const j = JSON.parse(await fs.readFile(path.join(dir, f), 'utf8')) as Record<string, unknown>;
      for (const [root, out] of [['NQ', nq], ['ES', es]] as const) {
        const arr = pick(j, root);
        if (arr) for (const x of arr) { const b = toBar(x); if (b) out.push(b); }
      }
    } catch { /* skip unreadable / non-bar fixtures */ }
  }
  if (nq.length < 100 || es.length < 100) return null;
  const NQ = sortDedupe(nq);
  const ES = sortDedupe(es);
  // Replay the trading day of the preferred entry (demo: true), else the latest day.
  const demoEntry = entries.find((e) => e && typeof e === 'object' && (e.demo === true || e.default === true));
  const date = (demoEntry?.date as string | undefined) ?? tradingDate(NQ[NQ.length - 1].t);
  const [y, m, d] = date.split('-').map(Number);
  const compact = (bs: Bar[]) => bs.map((b) => [b.t, b.o, b.h, b.l, b.c, b.v] as [number, number, number, number, number, number]);
  return { label: `fixture ${date}`, replayStart: etToUtc(y, m, d, 8, 45), replayEnd: etToUtc(y, m, d, 16, 0), bars: { NQ: compact(NQ), ES: compact(ES) } };
}
