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
  // Replay day: an explicit demo entry, else the best planted NY-session setup (won, SMT preferred), else the latest day.
  const m = (Array.isArray(manifest) ? {} : manifest) as { plants?: Array<Record<string, unknown>> };
  const demoEntry = entries.find((e) => e && typeof e === 'object' && (e.demo === true || e.default === true));
  const nyPlants = (m.plants ?? []).filter((p) => {
    const et = String(p.sweepEt ?? '');
    const hhmm = et.slice(11, 16);
    return p.flaggedByDefault !== false && hhmm >= '09:00' && hhmm < '15:30' && (p.expected as { final?: string } | undefined)?.final === 'won';
  });
  nyPlants.sort((a, b) => Number(!!b.smt) - Number(!!a.smt));
  const date = (demoEntry?.date as string | undefined) ?? (demoEntry?.tradingDate as string | undefined) ??
    (nyPlants[0]?.tradingDate as string | undefined) ?? tradingDate(nq[nq.length - 1].t);
  const [y, m2, d] = date.split('-').map(Number);
  const prev = new Date(Date.UTC(y, m2 - 1, d - 1));
  const dayEnd = etToUtc(y, m2, d, 17, 0);
  const histFrom = etToUtc(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate(), 18, 0) - 10 * 86_400_000;
  const NQ = sortDedupe(nq).filter((b) => b.t >= histFrom && b.t < dayEnd);
  const ES = sortDedupe(es).filter((b) => b.t >= histFrom && b.t < dayEnd);
  if (NQ.length < 100 || ES.length < 100) return null;
  const replayStart = etToUtc(y, m2, d, 8, 45);
  const replayEnd = etToUtc(y, m2, d, 16, 0);
  const compact = (bs: Bar[]) => bs.map((b) => [b.t, b.o, b.h, b.l, b.c, b.v] as [number, number, number, number, number, number]);
  return { label: `fixture ${date}`, replayStart, replayEnd, bars: { NQ: compact(NQ), ES: compact(ES) } };
}
