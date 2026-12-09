/**
 * Fixture generator: realistic, seeded 1m bars for NQ, ES, QQQ and SPY with planted TJR setups.
 *
 *   npx tsx scripts/gen-fixtures.ts
 *
 * Writes fixtures/days/<tradingDate>.json, fixtures/manifest.json and fixtures/yahoo-sample-chart.json.
 *
 * Background: a random walk with ET-session volatility (quiet Asia, active London, busiest NY AM),
 * a per-day drift and mild mean reversion so NQ stays in ~21,000–22,000. ES = NQ / ~3.6 with its
 * own mean-reverting noise; QQQ/SPY follow NQ/ES through slowly drifting ratios, 04:00–20:00 ET only.
 * Futures trade 18:00–17:00 ET with the daily halt and no weekend bars.
 *
 * Plants: each one shapes the path from the level's formation to the sweep (price kept off the
 * level), then scripts the textbook sequence bar by bar in "distance from the level" space:
 * approach with a clear swing → sweep wick + reclaim → displacement candle that closes through
 * the swing (MSS) leaving an FVG → retrace / outcome. The generator asks the engine for the
 * setup's target only to script how far the winning/losing leg runs, then self-checks every
 * plant against a full engine run and exits non-zero on any mismatch.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MINUTE_MS, ceilToTick, etDateTimeToEpoch, etMinuteOfDay, floorToTick, formatEt, gaussian, isProxyOpen,
  mulberry32, roundToTick, tradingDateOf, tradingDayBounds, addDays, dayOfWeek,
  type EngineConfig, type Level, type LevelKind, type QualifiedBar, type Setup, type SetupStage,
} from '../packages/core/src/index';
import { DEFAULT_ENGINE_CONFIG, runEngine } from '../packages/engine/src/index';

const ROOT_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT_DIR, 'fixtures');
const SEED = 20261028;
const TICK = 0.25;

/** 12 trading days spanning the 2026-11-01 DST change (EDT → EST) and two week boundaries. */
const TRADING_DATES = [
  '2026-10-28', '2026-10-29', '2026-10-30',
  '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-11-06',
  '2026-11-09', '2026-11-10', '2026-11-11', '2026-11-12',
];

/* ───────────────────────── Plant specs ───────────────────────── */

type Outcome = 'won' | 'lost' | 'invalidated' | 'expired';

interface PlantSpec {
  id: string;
  date: string;
  description: string;
  /** Liquidity side swept: buy (highs) → short; sell (lows) → long. */
  side: 'buy' | 'sell';
  levelKind: LevelKind;
  /** ET time the path shaping starts (at/after the level forms). */
  shapeFrom: string;
  /** ET time of the sweep bar. */
  sweepAt: string;
  outcome: Outcome;
  /** ES fails to take its matching level (SMT divergence). */
  smt: boolean;
  /** Expected to be flagged with the default config (killzoneOnly). */
  flaggedByDefault: boolean;
}

const PLANTS: PlantSpec[] = [
  { id: 'P1-short-london-high-won', date: '2026-10-29', description: 'London high swept 09:45, MSS with displacement, FVG retrace, target hit', side: 'buy', levelKind: 'LON_H', shapeFrom: '05:00', sweepAt: '09:45', outcome: 'won', smt: false, flaggedByDefault: true },
  { id: 'P2-long-london-low-won', date: '2026-10-30', description: 'London low swept 09:50, MSS up, FVG retrace, target hit', side: 'sell', levelKind: 'LON_L', shapeFrom: '05:00', sweepAt: '09:50', outcome: 'won', smt: false, flaggedByDefault: true },
  { id: 'P3-long-asia-low-london-won', date: '2026-11-02', description: 'Asia low swept 03:10 in the London killzone (first day after DST ends), target hit', side: 'sell', levelKind: 'ASIA_L', shapeFrom: '00:00', sweepAt: '03:10', outcome: 'won', smt: false, flaggedByDefault: true },
  { id: 'P4-short-smt-won', date: '2026-11-03', description: 'NQ sweeps London high 10:00 while ES fails to (bearish SMT), target hit', side: 'buy', levelKind: 'LON_H', shapeFrom: '05:00', sweepAt: '10:00', outcome: 'won', smt: true, flaggedByDefault: true },
  { id: 'P5-short-invalidated', date: '2026-11-04', description: 'London high swept 09:40, next bar closes back above it (a run, not a sweep)', side: 'buy', levelKind: 'LON_H', shapeFrom: '05:00', sweepAt: '09:40', outcome: 'invalidated', smt: false, flaggedByDefault: true },
  { id: 'P6-long-lost', date: '2026-11-05', description: 'London low swept 09:55, MSS up, FVG retrace triggers, then the stop is hit', side: 'sell', levelKind: 'LON_L', shapeFrom: '05:00', sweepAt: '09:55', outcome: 'lost', smt: false, flaggedByDefault: true },
  { id: 'P7-short-expired', date: '2026-11-06', description: 'London high swept 10:05, armed, price never retraces into the FVG', side: 'buy', levelKind: 'LON_H', shapeFrom: '05:00', sweepAt: '10:05', outcome: 'expired', smt: false, flaggedByDefault: true },
  { id: 'P8-short-outside-killzone', date: '2026-11-09', description: 'Textbook short on the NY AM high at 12:30 (NY lunch, outside any killzone)', side: 'buy', levelKind: 'NY_H', shapeFrom: '11:30', sweepAt: '12:30', outcome: 'won', smt: false, flaggedByDefault: false },
  { id: 'P9-long-london-low-won', date: '2026-11-11', description: 'London low swept 10:15, MSS up, FVG retrace, target hit', side: 'sell', levelKind: 'LON_L', shapeFrom: '05:00', sweepAt: '10:15', outcome: 'won', smt: false, flaggedByDefault: true },
];

/* ───────────────────────── Script geometry (distance-from-level space) ───────────────────────── */

/**
 * A scripted bar in "x" = distance from the swept level on the original side (x > 0: not
 * through the level; x < 0: beyond it). `near` = closest approach to the level (min x),
 * `far` = furthest from it (max x).
 */
interface XBar { o: number; c: number; near: number; far: number }

/** Approach: a clear swing (pivot away from the level at S−9) then a steady push into the level. */
const APPROACH: XBar[] = [
  { o: 0, c: 26, near: 25, far: 27.5 }, // S-12 (o patched to the previous close)
  { o: 26, c: 28, near: 25.5, far: 29.5 }, // S-11
  { o: 28, c: 29, near: 27.5, far: 30.25 }, // S-10
  { o: 29, c: 27, near: 26.5, far: 31 }, // S-9  swing (the structure the MSS will break)
  // Wicks overlap two bars back (no accidental bullish/bearish gaps in the approach).
  { o: 27, c: 24, near: 21.5, far: 30 }, // S-8
  { o: 24, c: 20, near: 17.5, far: 27 }, // S-7
  { o: 20, c: 17, near: 14.5, far: 23 }, // S-6
  { o: 17, c: 14, near: 11.5, far: 20 }, // S-5
  { o: 14, c: 12, near: 9.5, far: 17 }, // S-4
  { o: 12, c: 9, near: 6.5, far: 15 }, // S-3
  { o: 9, c: 7, near: 4.5, far: 12 }, // S-2
  { o: 7, c: 5, near: 2.5, far: 10 }, // S-1
];
const SWING_X = 31;
/** Displacement leg after the sweep: A, B (displacement through the swing), C (leaves the FVG A.near..C.near), D. */
const LEG: XBar[] = [
  { o: 3, c: 8, near: 1.5, far: 9 }, // A
  { o: 8, c: 34, near: 5.5, far: 36 }, // B (overlaps the sweep bar's low, so no S/A/B gap): body 26 ≫ 1.5×ATR, closes beyond the S-9 swing (x=31)
  { o: 34, c: 50, near: 14, far: 56 }, // C: high stays below A's low → FVG [x 9 .. 14]
  { o: 50, c: 44, near: 33, far: 52 }, // D: overlaps B so no second gap
];
const FVG_NEAR_X = 9; // A.far
const FVG_FAR_X = 14; // C.near → entry edge (x=14)
/** Retrace into the FVG: E1–E3 then the trigger bar E4 (near 13 ≤ 14). */
const RETRACE: XBar[] = [
  { o: 44, c: 30, near: 29, far: 45 },
  { o: 30, c: 22, near: 21, far: 31 },
  { o: 22, c: 17, near: 15.5, far: 23 },
  { o: 17, c: 18, near: 13, far: 19 },
];

/* ───────────────────────── Generator state ───────────────────────── */

const rand = mulberry32(SEED);
const N = () => gaussian(rand);

const nq: QualifiedBar[] = [];
const es: QualifiedBar[] = [];
let nqClose = 21480;
let esClose = 21480 / 3.6;
let ratio = 3.6; // NQ / ES
let esNoise = 0;
let dayDrift = 0;
const ANCHOR = 21500;

/** 1m volatility (points, NQ) by ET minute of day: quiet Asia, active London, busiest NY AM. */
function sigmaAt(min: number): number {
  if (min >= 18 * 60 && min < 20 * 60) return 1.6;
  if (min >= 20 * 60 || min < 2 * 60) return 2.0;
  if (min < 5 * 60) return 3.4;
  if (min < 8 * 60 + 30) return 2.6;
  if (min < 9 * 60 + 30) return 3.8;
  if (min < 11 * 60 + 30) return 5.4;
  if (min < 13 * 60 + 30) return 3.4;
  if (min < 16 * 60) return 4.4;
  return 2.4;
}

function volumeAt(min: number, move: number, sigma: number, base: number): number {
  const sess = min >= 9 * 60 + 30 && min < 16 * 60 ? 6 : min >= 2 * 60 && min < 9 * 60 + 30 ? 2.5 : 1;
  return Math.max(1, Math.round(base * sess * (0.6 + 0.4 * rand() + Math.abs(move) / (sigma * 2))));
}

function mkBar(t: number, o: number, h: number, l: number, c: number, v: number): QualifiedBar {
  o = roundToTick(o, TICK);
  c = roundToTick(c, TICK);
  h = Math.max(ceilToTick(h, TICK), o, c);
  l = Math.min(floorToTick(l, TICK), o, c);
  return { t, o, h, l, c, v, quality: 'replay' };
}

/** ES bar derived from an NQ bar: NQ / ratio plus mean-reverting idiosyncratic noise. */
function esFrom(n: QualifiedBar): QualifiedBar {
  ratio *= Math.exp(0.000015 * N());
  ratio = Math.min(3.66, Math.max(3.54, ratio));
  esNoise = 0.97 * esNoise + 0.22 * N();
  const o = esClose;
  const c = n.c / ratio + esNoise;
  const up = (n.h - Math.max(n.o, n.c)) / ratio + Math.abs(N()) * 0.08;
  const dn = (Math.min(n.o, n.c) - n.l) / ratio + Math.abs(N()) * 0.08;
  const b = mkBar(n.t, o, Math.max(o, c) + up, Math.min(o, c) - dn, c, Math.round(n.v * (1.6 + 0.6 * rand())));
  return b;
}

function pushPair(n: QualifiedBar, e: QualifiedBar): void {
  nq.push(n);
  es.push(e);
  nqClose = n.c;
  esClose = e.c;
}

function randomBar(t: number): void {
  const min = etMinuteOfDay(t);
  const sigma = sigmaAt(min);
  const o = nqClose;
  const mu = dayDrift - 0.0006 * (o - ANCHOR);
  const c = o + mu + sigma * N();
  const h = Math.max(o, c) + Math.abs(N()) * sigma * 0.45;
  const l = Math.min(o, c) - Math.abs(N()) * sigma * 0.45;
  const n = mkBar(t, o, h, l, c, volumeAt(min, c - o, sigma, 450));
  pushPair(n, esFrom(n));
}

/* ───────────────────────── Plants ───────────────────────── */

interface PlantResult {
  spec: PlantSpec;
  level: Level;
  esLevel: Level | null;
  sweepT: number;
  wick: number;
  zone: { top: number; bottom: number };
  entry: number;
  stop: number;
  target1: number | null;
}

const results: PlantResult[] = [];

function engineAt(asOf: number, cfg?: Partial<EngineConfig>) {
  return runEngine({ bars: { NQ: nq, ES: es }, config: { ...DEFAULT_ENGINE_CONFIG, entryTimeframes: ['1m'], ...cfg }, asOf });
}

/** Clamp a bar so no part of it trades closer than `minX` to the level (x-space distance). */
function keepOff(b: QualifiedBar, L: number, d: number, minX: number): QualifiedBar {
  const limit = L - d * minX; // price no bar may reach (towards the level)
  const cap = (p: number) => (d > 0 ? Math.min(p, limit) : Math.max(p, limit));
  const o = cap(b.o);
  const c = cap(b.c);
  const h = d > 0 ? cap(b.h) : b.h;
  const l = d > 0 ? b.l : cap(b.l);
  return mkBar(b.t, o, Math.max(h, o, c), Math.min(l, o, c), c, b.v);
}

function runPlant(spec: PlantSpec, w0: number): number {
  const d = spec.side === 'buy' ? 1 : -1;
  const S = etDateTimeToEpoch(spec.date === tradingDateOf(w0) && spec.sweepAt >= '18:00' ? addDays(spec.date, -1) : spec.date, spec.sweepAt);
  const snap = engineAt(w0, { killzoneOnly: false });
  const pick = (root: 'NQ' | 'ES') => snap.levels
    .filter((l) => l.root === root && l.kind === spec.levelKind && l.sweptAt === undefined)
    .sort((a, b) => b.formedAt - a.formedAt)[0];
  const level = pick('NQ');
  if (!level) throw new Error(`${spec.id}: no untaken ${spec.levelKind} at ${formatEt(w0)}`);
  const esLevel = snap.levels.find((l) => l.root === 'ES' && l.kind === level.kind && l.formedAt === level.formedAt) ?? null;
  const L = level.price;
  const EL = esLevel?.price ?? NaN;
  const sweepable = new Set(DEFAULT_ENGINE_CONFIG.sweepableLevels);
  // Wick depth: up to 5 points, never reaching the next sweepable level beyond (keeps the sweep unambiguous).
  const beyond = snap.levels
    .filter((l) => l.root === 'NQ' && l.id !== level.id && l.side === level.side && sweepable.has(l.kind) && l.sweptAt === undefined && d * (l.price - L) > 0)
    .map((l) => d * (l.price - L));
  const wick = Math.min(5, ...beyond.map((x) => x - TICK));
  if (wick < 1) throw new Error(`${spec.id}: next level too close beyond ${L}`);
  const P = (x: number) => L - d * x;
  const fromX = (t: number, x: XBar, v: number): QualifiedBar =>
    mkBar(t, P(x.o), d > 0 ? P(x.near) : P(x.far), d > 0 ? P(x.far) : P(x.near), P(x.c), v);
  const esLimit = (b: QualifiedBar, minX: number) => (Number.isFinite(EL) ? keepOff(b, EL, d, minX) : b);

  // Segment 1: mean-reverting path (excursion, then ~30 points off the level), never within 4 points.
  const seg1End = S - 12 * MINUTE_MS;
  const p0 = nqClose;
  const steps = Math.max(1, (seg1End - w0) / MINUTE_MS);
  let t = w0;
  for (let k = 0; t < seg1End; k++, t += MINUTE_MS) {
    const min = etMinuteOfDay(t);
    const sigma = sigmaAt(min) * 0.7;
    // First 40%: excursion ~95 points away (leaves the opposing swing = the setup's target),
    // then back to ~30 points off the level for the approach.
    const f = (k + 1) / steps;
    const target = f < 0.4 ? p0 + ((P(95) - p0) * f) / 0.4 : P(95) + ((P(30) - P(95)) * (f - 0.4)) / 0.6;
    const o = nqClose;
    const c = o + 0.12 * (target - o) + sigma * N();
    const raw = mkBar(t, o, Math.max(o, c) + Math.abs(N()) * sigma * 0.4, Math.min(o, c) - Math.abs(N()) * sigma * 0.4, c, volumeAt(min, c - o, sigma, 450));
    const n = keepOff(raw, L, d, 4);
    pushPair(n, esLimit(esFrom(n), 0.75));
  }
  // Segment 2: scripted approach with the reference swing at S-9.
  for (let k = 0; k < APPROACH.length; k++, t += MINUTE_MS) {
    const x = { ...APPROACH[k] };
    if (k === 0) x.o = d * (L - nqClose);
    x.near = Math.min(x.near, x.o, x.c);
    x.far = Math.max(x.far, x.o, x.c);
    const n = fromX(t, x, 2500 + Math.round(1500 * rand()));
    pushPair(n, esLimit(esFrom(n), 0.75));
  }
  // Sweep bar: wick through the level, close back inside.
  const sweepX: XBar = { o: 5, c: 3, near: -wick, far: 6 };
  {
    const n = fromX(t, sweepX, 9000);
    let e = esFrom(n);
    if (spec.smt || !Number.isFinite(EL)) e = esLimit(e, 1.25);
    else {
      // ES takes its level too (no divergence): wick 1 point through, close back inside.
      const inside = keepOff(e, EL, d, 0.5);
      e = mkBar(t, inside.o, d > 0 ? EL + 1 : inside.h, d > 0 ? inside.l : EL - 1, inside.c, inside.v);
    }
    pushPair(n, e);
    t += MINUTE_MS;
  }
  const stop = roundToTick(P(-wick) + d * DEFAULT_ENGINE_CONFIG.stopPadTicks * TICK, TICK);

  if (spec.outcome === 'invalidated') {
    // The very next bar closes back beyond the level, then price keeps running.
    const run: XBar[] = [
      { o: 3, c: -2, near: -3.5, far: 4 },
      { o: -2, c: -9, near: -10, far: -1 },
      { o: -9, c: -15, near: -16, far: -8 },
      { o: -15, c: -19, near: -21, far: -13 },
      { o: -19, c: -24, near: -26, far: -18 },
    ];
    for (const x of run) {
      const n = fromX(t, x, 6000);
      pushPair(n, esFrom(n));
      t += MINUTE_MS;
    }
    results.push({ spec, level, esLevel, sweepT: S, wick, zone: { top: NaN, bottom: NaN }, entry: NaN, stop, target1: null });
    return t;
  }

  for (const x of LEG) {
    const n = fromX(t, x, 8000);
    pushPair(n, spec.smt ? esLimit(esFrom(n), 1.25) : esFrom(n));
    t += MINUTE_MS;
  }
  const zone = { top: Math.max(P(FVG_NEAR_X), P(FVG_FAR_X)), bottom: Math.min(P(FVG_NEAR_X), P(FVG_FAR_X)) };
  const entry = P(FVG_FAR_X);

  // Ask the engine where target 1 is (only to script how far the outcome leg runs).
  const armedSnap = engineAt(t, { killzoneOnly: false });
  const setup = armedSnap.setups.find((s) => s.root === 'NQ' && s.tf === '1m' && s.sweep.t === S);
  if (!setup || setup.stage !== 'armed') {
    if (process.env.KZ_DEBUG) { console.log(JSON.stringify(setup, null, 1)); for (const b of nq.slice(-20)) console.log(formatEt(b.t), b.o, b.h, b.l, b.c); }
    throw new Error(`${spec.id}: expected an armed setup at ${formatEt(t)}, got ${setup ? `${setup.stage}: ${setup.events.map((e) => e.note).join(' | ')}` : 'none'}`);
  }
  if (setup.entry !== entry || setup.stop !== stop) throw new Error(`${spec.id}: entry/stop ${setup.entry}/${setup.stop} != planted ${entry}/${stop}`);
  const t1 = setup.targets[0].price;
  const t1x = d * (L - t1);

  const script: XBar[] = [];
  if (spec.outcome === 'expired') {
    // Drift below the gap without touching it or the target.
    let c = 44;
    for (let k = 0; k < DEFAULT_ENGINE_CONFIG.maxBarsToTrigger + 12; k++) {
      const next = Math.min(Math.min(48, t1x - 6), Math.max(24, 37 + 9 * Math.sin(k / 3) + 1.5 * N()));
      script.push({ o: c, c: next, near: Math.max(22, Math.min(c, next) - 1.5), far: Math.min(t1x - 3, Math.max(c, next) + 1.5) });
      c = next;
    }
  } else {
    script.push(...RETRACE);
    if (spec.outcome === 'won') {
      let c = RETRACE[RETRACE.length - 1].c;
      while (c < t1x + 6) {
        const next = c + 5 + 2.5 * rand();
        script.push({ o: c, c: next, near: Math.max(c - 1.5, 15), far: next + 1.5 });
        c = next;
      }
    } else {
      // lost: grind back through entry to the stop.
      const stopX = -wick - DEFAULT_ENGINE_CONFIG.stopPadTicks * TICK;
      script.push(
        { o: 18, c: 11, near: 10, far: 19 },
        { o: 11, c: 5, near: 4, far: 12 },
        { o: 5, c: 0, near: -1, far: 6 },
        { o: 0, c: stopX - 1, near: stopX - 2.5, far: 1 },
      );
    }
  }
  for (const x of script) {
    const n = fromX(t, x, 5000 + Math.round(2000 * rand()));
    pushPair(n, esFrom(n));
    t += MINUTE_MS;
  }
  results.push({ spec, level, esLevel, sweepT: S, wick, zone, entry, stop, target1: t1 });
  return t;
}

/* ───────────────────────── Main loop ───────────────────────── */

for (const date of TRADING_DATES) {
  const { start, end } = tradingDayBounds(date);
  dayDrift = 0.07 * N();
  // Small overnight gap at the reopen.
  nqClose = roundToTick(nqClose + 6 * N(), TICK);
  const plants = PLANTS.filter((p) => p.date === date);
  let t = start;
  while (t < end) {
    const plant = plants.find((p) => {
      const startDate = p.shapeFrom >= '18:00' ? addDays(date, -1) : date;
      return etDateTimeToEpoch(startDate, p.shapeFrom) === t;
    });
    if (plant) t = runPlant(plant, t);
    else {
      randomBar(t);
      t += MINUTE_MS;
    }
  }
}

/* ───────────────────────── Proxies (QQQ / SPY) ───────────────────────── */

function proxies(fut: QualifiedBar[], startRatio: number, base: number): QualifiedBar[] {
  const byT = new Map(fut.map((b) => [b.t, b]));
  const out: QualifiedBar[] = [];
  const first = tradingDayBounds(TRADING_DATES[0]).start;
  const last = tradingDayBounds(TRADING_DATES[TRADING_DATES.length - 1]).end + 3 * 60 * MINUTE_MS;
  let r = startRatio;
  let px = fut[0].c / r;
  const cents = (x: number) => Math.round(x * 100) / 100;
  for (let t = first; t < last; t += MINUTE_MS) {
    if (!isProxyOpen(t)) continue;
    r *= Math.exp(0.00001 * N());
    const f = byT.get(t);
    const noise = () => 0.004 * N();
    let o: number, h: number, l: number, c: number;
    if (f) {
      o = f.o / r + noise();
      c = f.c / r + noise();
      h = Math.max(o, c, f.h / r);
      l = Math.min(o, c, f.l / r);
    } else {
      // Futures halted (17:00–18:00) but equities still trade extended hours: small own walk.
      o = px;
      c = px + 0.03 * N();
      h = Math.max(o, c) + Math.abs(0.02 * N());
      l = Math.min(o, c) - Math.abs(0.02 * N());
    }
    const min = etMinuteOfDay(t);
    const rth = min >= 9 * 60 + 30 && min < 16 * 60;
    const v = Math.round(base * (rth ? 1 : 0.08) * (0.5 + rand()));
    o = cents(o); c = cents(c); h = cents(Math.max(h, o, c)); l = cents(Math.min(l, o, c));
    out.push({ t, o, h, l, c, v, quality: 'replay' });
    px = c;
  }
  return out;
}

const qqq = proxies(nq, 41.3, 180_000);
const spy = proxies(es, 10.05, 220_000);

/* ───────────────────────── Self-check ───────────────────────── */

const STAGES: Record<Outcome, SetupStage[]> = {
  won: ['swept', 'shifted', 'armed', 'triggered', 'won'],
  lost: ['swept', 'shifted', 'armed', 'triggered', 'lost'],
  invalidated: ['swept', 'invalidated'],
  expired: ['swept', 'shifted', 'armed', 'expired'],
};

const full = runEngine({ bars: { NQ: nq, ES: es }, config: DEFAULT_ENGINE_CONFIG });
const fullAll = runEngine({ bars: { NQ: nq, ES: es }, config: { ...DEFAULT_ENGINE_CONFIG, killzoneOnly: false } });
let failures = 0;
const find = (setups: Setup[], r: PlantResult) => setups.find((s) => s.root === 'NQ' && s.tf === '1m' && s.sweep.t === r.sweepT);
for (const r of results) {
  const s = find(r.spec.flaggedByDefault ? full.setups : fullAll.setups, r);
  const expect = STAGES[r.spec.outcome];
  const got = s?.events.map((e) => e.stage) ?? [];
  const okStages = JSON.stringify(got) === JSON.stringify(expect);
  const okSmt = !!s && !!s.smt === r.spec.smt;
  const okKind = !!s && s.sweep.level.kind === r.spec.levelKind;
  const okDefault = r.spec.flaggedByDefault || !find(full.setups, r);
  const ok = okStages && okSmt && okKind && okDefault;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${r.spec.id.padEnd(30)} ${formatEt(r.sweepT)}  ${got.join('>') || '(none)'}${s?.smt ? '  SMT' : ''}  rr=${s?.rr ?? '-'} score=${s?.score ?? '-'}`);
  if (!ok && s) for (const e of s.events) console.log(`       ${formatEt(e.t)} ${e.stage}: ${e.note}`);
}

/* ───────────────────────── Write files ───────────────────────── */

rmSync(join(OUT, 'days'), { recursive: true, force: true });
mkdirSync(join(OUT, 'days'), { recursive: true });

/** Proxy bars after 17:00 Friday belong to Friday's file (no Saturday trading date). */
function fileDateOf(t: number): string {
  let d = tradingDateOf(t);
  while (dayOfWeek(d) === 6 || dayOfWeek(d) === 0) d = addDays(d, -1);
  return d;
}

const days = TRADING_DATES.map((date) => {
  const { start, end } = tradingDayBounds(date);
  const inDay = (b: QualifiedBar) => b.t >= start && b.t < end;
  const inFile = (b: QualifiedBar) => fileDateOf(b.t) === date;
  const file = {
    tradingDate: date,
    start,
    end,
    quality: 'replay',
    bars: { NQ: nq.filter(inDay), ES: es.filter(inDay), QQQ: qqq.filter(inFile), SPY: spy.filter(inFile) },
  };
  writeFileSync(join(OUT, 'days', `${date}.json`), JSON.stringify(file));
  return {
    tradingDate: date,
    file: `days/${date}.json`,
    start, end,
    bars: { NQ: file.bars.NQ.length, ES: file.bars.ES.length, QQQ: file.bars.QQQ.length, SPY: file.bars.SPY.length },
    nqRange: { high: Math.max(...file.bars.NQ.map((b) => b.h)), low: Math.min(...file.bars.NQ.map((b) => b.l)) },
  };
});

const manifest = {
  generator: 'scripts/gen-fixtures.ts',
  seed: SEED,
  quality: 'replay',
  notes: [
    'Bars are QualifiedBar objects (t = bar open, epoch ms UTC). Futures: 18:00–17:00 ET Sun–Fri; proxies: 04:00–20:00 ET weekdays.',
    'Day files hold one CME trading date each (18:00 ET previous day → 17:00 ET). Proxy bars after 17:00 are filed under the trading date they belong to (Friday evening → Friday).',
    'The DST change (EDT → EST) happens on 2026-11-01, between the 10-30 and 11-02 files.',
    'Plants are on NQ, 1m entry timeframe. Expected stages assume DEFAULT_ENGINE_CONFIG; flaggedByDefault=false plants are found only with killzoneOnly=false.',
  ],
  days,
  plants: results.map((r) => ({
    id: r.spec.id,
    tradingDate: r.spec.date,
    description: r.spec.description,
    root: 'NQ',
    tf: '1m',
    direction: r.spec.side === 'buy' ? 'short' : 'long',
    levelKind: r.spec.levelKind,
    levelId: r.level.id,
    levelPrice: r.level.price,
    esLevelPrice: r.esLevel?.price ?? null,
    sweepT: r.sweepT,
    sweepEt: formatEt(r.sweepT),
    sweepExtreme: roundToTick(r.level.price + (r.spec.side === 'buy' ? r.wick : -r.wick), TICK),
    killzone: r.spec.flaggedByDefault,
    flaggedByDefault: r.spec.flaggedByDefault,
    smt: r.spec.smt,
    expected: { stages: STAGES[r.spec.outcome], final: r.spec.outcome },
    zone: Number.isFinite(r.zone.top) ? r.zone : null,
    entry: Number.isFinite(r.entry) ? r.entry : null,
    stop: r.stop,
    target1: r.target1,
  })),
};
writeFileSync(join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 2));

/* ───────────────────────── Yahoo v8 chart sample ───────────────────────── */

/**
 * Hand-built in the exact shape of
 *   GET https://query1.finance.yahoo.com/v8/finance/chart/NQ=F?interval=1m&range=1d
 * including Yahoo quirks: timestamps in seconds, float32-ish prices, a null row (missing minute),
 * and a still-forming last bar.
 */
{
  const date = TRADING_DATES[TRADING_DATES.length - 1];
  const nyOpen = etDateTimeToEpoch(date, '09:30');
  const bars = nq.filter((b) => b.t >= nyOpen && b.t < nyOpen + 60 * MINUTE_MS);
  const f32 = (x: number) => Math.fround(x);
  const nullAt = 17;
  const sec = (t: number) => Math.floor(t / 1000);
  const { start, end } = tradingDayBounds(date);
  const last = bars[bars.length - 1];
  const prev = nq.filter((b) => b.t < start).at(-1)!;
  const period = (s: number, e: number) => ({ timezone: 'EST', start: sec(s), end: sec(e), gmtoffset: -18000 });
  const sample = {
    chart: {
      result: [
        {
          meta: {
            currency: 'USD',
            symbol: 'NQ=F',
            exchangeName: 'CME',
            fullExchangeName: 'CME',
            instrumentType: 'FUTURE',
            firstTradeDate: 969249600,
            regularMarketTime: sec(last.t) + 42,
            hasPrePostMarketData: false,
            gmtoffset: -18000,
            timezone: 'EST',
            exchangeTimezoneName: 'America/New_York',
            regularMarketPrice: last.c,
            fiftyTwoWeekHigh: 22411.5,
            fiftyTwoWeekLow: 16460.25,
            regularMarketDayHigh: Math.max(...bars.map((b) => b.h)),
            regularMarketDayLow: Math.min(...bars.map((b) => b.l)),
            regularMarketVolume: bars.reduce((a, b) => a + b.v, 0),
            longName: 'Nasdaq 100 Dec 26',
            shortName: 'Nasdaq 100 Dec 26',
            chartPreviousClose: prev.c,
            previousClose: prev.c,
            scale: 3,
            priceHint: 2,
            currentTradingPeriod: {
              pre: period(start, start),
              regular: period(start, end),
              post: period(end, end),
            },
            tradingPeriods: [[period(start, end)]],
            dataGranularity: '1m',
            range: '1d',
            validRanges: ['1d', '5d', '1mo', '3mo', '6mo', 'ytd', '1y', '2y', '5y', '10y', 'max'],
          },
          timestamp: bars.map((b) => sec(b.t)),
          indicators: {
            quote: [
              {
                open: bars.map((b, i) => (i === nullAt ? null : f32(b.o))),
                high: bars.map((b, i) => (i === nullAt ? null : f32(b.h))),
                low: bars.map((b, i) => (i === nullAt ? null : f32(b.l))),
                close: bars.map((b, i) => (i === nullAt ? null : f32(b.c))),
                volume: bars.map((b, i) => (i === nullAt ? null : i === bars.length - 1 ? Math.round(b.v / 3) : b.v)),
              },
            ],
          },
        },
      ],
      error: null,
    },
  };
  writeFileSync(join(OUT, 'yahoo-sample-chart.json'), JSON.stringify(sample, null, 2));
}

console.log(`\nwrote ${days.length} day files, ${nq.length} NQ / ${es.length} ES / ${qqq.length} QQQ / ${spy.length} SPY bars; ${results.length} plants`);
if (failures > 0) {
  console.error(`${failures} plant(s) failed the self-check`);
  process.exit(1);
}
