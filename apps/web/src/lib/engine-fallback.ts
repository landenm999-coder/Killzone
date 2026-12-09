/**
 * TEMPORARY minimal detector used only when @kz/engine has not shipped runEngine yet.
 * Asia/London/prior-day level sweep → close beyond pre-sweep range (MSS) → entry at the shift candle's
 * body midpoint → stop beyond the sweep extreme → 2.5R target. Deterministic, no lookahead.
 */
import type { EngineInput, EngineSnapshot, Level, LevelKind, QualifiedBar, Root, Setup, SetupEvent, SetupStage } from '@kz/core';
import { etClock, etToUtc, tradingDayStart, DAY, MINUTE, worstQuality } from '@kz/data';

const TICK = 0.25;

function hash(s: string): string {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return (h >>> 0).toString(36);
}

function hl(bars: QualifiedBar[], from: number, to: number): { h: number; l: number } | null {
  let h = -Infinity, l = Infinity;
  for (const b of bars) if (b.t >= from && b.t < to) { h = Math.max(h, b.h); l = Math.min(l, b.l); }
  return Number.isFinite(h) ? { h, l } : null;
}

function levelsFor(root: Root, bars: QualifiedBar[], asOf: number): Level[] {
  const dayStart = tradingDayStart(asOf);
  const c = etClock(asOf);
  const today = (hh: number) => etToUtc(c.y, c.m, c.d, hh, 0);
  const out: Level[] = [];
  const push = (kind: LevelKind, price: number, formedAt: number, side: 'buy' | 'sell') => {
    if (formedAt <= asOf) out.push({ id: `${root}:${kind}:${formedAt}`, root, kind, price, side, formedAt, quality: 'replay' });
  };
  const prev = hl(bars, dayStart - DAY, dayStart - 60 * MINUTE);
  if (prev) { push('PDH', prev.h, dayStart, 'buy'); push('PDL', prev.l, dayStart, 'sell'); }
  const asia = hl(bars, dayStart + 2 * 60 * MINUTE, dayStart + 6 * 60 * MINUTE);
  if (asia) { push('ASIA_H', asia.h, dayStart + 6 * 60 * MINUTE, 'buy'); push('ASIA_L', asia.l, dayStart + 6 * 60 * MINUTE, 'sell'); }
  const lonEnd = c.hh >= 18 ? Infinity : today(5);
  const lon = hl(bars, today(2), today(5));
  if (lon && Number.isFinite(lonEnd)) { push('LON_H', lon.h, lonEnd, 'buy'); push('LON_L', lon.l, lonEnd, 'sell'); }
  return out;
}

export function fallbackRunEngine(input: EngineInput): EngineSnapshot {
  const roots = Object.keys(input.bars) as Root[];
  const lastT = Math.max(0, ...roots.map((r) => input.bars[r]?.at(-1)?.t ?? 0));
  const asOf = input.asOf ?? lastT + MINUTE;
  const levels: Level[] = [];
  const setups: Setup[] = [];

  for (const root of roots) {
    const bars = (input.bars[root] ?? []).filter((b) => b.t + MINUTE <= asOf);
    if (bars.length < 30) continue;
    const lv = levelsFor(root, bars, asOf);
    levels.push(...lv);
    const quality = worstQuality(bars.slice(-30).map((b) => b.quality));
    for (const level of lv) {
      const startIdx = bars.findIndex((b) => b.t >= level.formedAt);
      if (startIdx < 0) continue;
      for (let i = startIdx; i < bars.length; i++) {
        const b = bars[i];
        const swept = level.side === 'buy' ? b.h >= level.price + TICK && b.c < level.price : b.l <= level.price - TICK && b.c > level.price;
        const broke = level.side === 'buy' ? b.c > level.price : b.c < level.price;
        if (broke && !swept) break; // level taken without reclaim: no setup off it
        if (!swept) continue;
        level.sweptAt = b.t;
        const dir: 'long' | 'short' = level.side === 'sell' ? 'long' : 'short';
        const s = buildSetup(root, dir, level, bars, i, quality);
        if (s) setups.push(s);
        break;
      }
    }
  }
  return { asOf, levels, swings: [], fvgs: [], breaks: [], sweeps: setups.map((s) => s.sweep), smt: [], bias: {}, session: null, setups };
}

function buildSetup(root: Root, dir: 'long' | 'short', level: Level, bars: QualifiedBar[], i: number, quality: QualifiedBar['quality']): Setup | null {
  const sb = bars[i];
  const long = dir === 'long';
  const extreme = long ? sb.l : sb.h;
  const id = `${root}-${dir}-${hash(`${root}|${dir}|${level.id}|${sb.t}`)}`;
  const pre = bars.slice(Math.max(0, i - 5), i);
  const ref = long ? Math.max(...pre.map((b) => b.h)) : Math.min(...pre.map((b) => b.l));
  const events: SetupEvent[] = [{ t: sb.t, stage: 'swept', note: `Swept ${level.kind} ${level.price}`, price: extreme }];
  const setup: Setup = {
    id, root, tf: '1m', direction: dir, stage: 'swept', createdAt: sb.t, updatedAt: sb.t,
    sweep: { id: `${id}:sw`, root, tf: '1m', t: sb.t, level, side: level.side === 'buy' ? 'buy' : 'sell', extreme, reclaimedAt: sb.t },
    targets: [], session: null, smt: null, bias: 'neutral', score: 55,
    scoreBreakdown: [{ key: 'level', label: `${level.kind} swept`, points: 25, max: 30, ok: true }],
    quality, events,
  };
  const set = (stage: SetupStage, t: number, note: string, price?: number) => {
    setup.stage = stage; setup.updatedAt = t; events.push({ t, stage, note, price });
    if (['won', 'lost', 'invalidated', 'expired'].includes(stage)) setup.closedAt = t;
  };
  let k = i + 1;
  for (; k < bars.length && k <= i + 20; k++) {
    const b = bars[k];
    if (long ? b.l < extreme : b.h > extreme) { set('invalidated', b.t, 'Sweep extreme taken'); return setup; }
    if (long ? b.c > ref : b.c < ref) break;
  }
  if (k >= bars.length) return setup;
  if (k > i + 20) { set('expired', bars[i + 20].t, 'No shift within 20 bars'); return setup; }
  const shiftBar = bars[k];
  const disp = Math.abs(shiftBar.c - shiftBar.o);
  setup.shift = { id: `${id}:mss`, root, tf: '1m', t: shiftBar.t, dir: long ? 'bull' : 'bear', kind: 'MSS', level: ref, swingT: pre[0]?.t ?? sb.t, displacement: true, strength: 1.5 };
  set('shifted', shiftBar.t, `MSS through ${ref}`, shiftBar.c);
  const entry = Math.round(((shiftBar.o + shiftBar.c) / 2) / TICK) * TICK;
  const stop = long ? extreme - 4 * TICK : extreme + 4 * TICK;
  const risk = Math.abs(entry - stop);
  if (!risk || disp < 4 * TICK) return setup;
  const target = long ? entry + risk * 2.5 : entry - risk * 2.5;
  Object.assign(setup, {
    entryZone: { kind: 'FVG', top: Math.max(shiftBar.o, shiftBar.c), bottom: Math.min(shiftBar.o, shiftBar.c), refId: `${id}:fvg` },
    entry, stop, rr: 2.5, targets: [{ price: Math.round(target / TICK) * TICK, label: 'T1 2.5R' }], score: 72,
  });
  set('armed', shiftBar.t, `Entry ${entry} · stop ${stop}`, entry);
  let triggered = false;
  for (let j = k + 1; j < bars.length; j++) {
    const b = bars[j];
    if (!triggered) {
      if (j > k + 30) { set('expired', b.t, 'Not triggered within 30 bars'); return setup; }
      if (long ? b.l <= entry : b.h >= entry) { triggered = true; set('triggered', b.t, `Filled ${entry}`, entry); }
      else continue;
    }
    if (long ? b.l <= stop : b.h >= stop) { set('lost', b.t, `Stop ${stop}`, stop); return setup; }
    if (long ? b.h >= setup.targets[0].price : b.l <= setup.targets[0].price) { set('won', b.t, `T1 ${setup.targets[0].price}`, setup.targets[0].price); return setup; }
  }
  return setup;
}
