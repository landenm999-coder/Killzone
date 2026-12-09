/**
 * TJR setup state machine (SPEC §4.2), one instance per qualifying sweep, per entry timeframe:
 *
 *   swept → shifted → armed → triggered → won | lost
 *        ↘ invalidated / expired (any time before triggered)
 *
 *  swept      Liquidity taken: a sweepable level ran and reclaimed (TJR step 1, "grab liquidity").
 *  shifted    First opposite structure break *with displacement* within maxBarsToShift
 *             (TJR step 2, the MSS/CHoCH that proves the reversal).
 *  armed      Entry zone found: the FVG left by the displacement leg (preferred), else an IFVG the
 *             leg closed through, else a retest of the broken swing (TJR step 3, "the retrace").
 *             Stop beyond the sweep extreme; target 1 = nearest untaken opposing liquidity.
 *             Rejected when R:R < minRR.
 *  triggered  Price trades back into the entry price.
 *  won/lost   Target 1 or stop first; if both inside one bar, assume the stop (conservative).
 *
 * Every transition uses only bars up to the bar being processed, so replaying with any asOf
 * gives a prefix of the full run (verified by the no-lookahead test).
 */
import {
  hashId, roundToTick, tradingDateOf, tradingDayOf, type Bias, type DataQuality,
  type EntryZoneKind, type Level, type Setup, type SetupEvent, type SetupStage,
  type SetupTarget, type SmtDivergence,
} from '@kz/core';
import { biasAt } from './bias';
import type { ResolvedConfig } from './config';
import type { RootCtx, TfCtx } from './context';
import { publicFvg, type FvgEx } from './fvg';
import { levelActive, levelTakenBy } from './levels';
import { worstQuality } from './resample';
import { scoreSetup, type ScoreInput } from './scoring';
import { sessionAt, sessionInstance } from './sessions';
import { smtForSweep } from './smt';
import { publicBreak } from './structure';
import { publicSweep, type SweepEx } from './sweeps';

const TERMINAL: ReadonlySet<SetupStage> = new Set(['won', 'lost', 'invalidated', 'expired']);

interface Sim {
  setup: Setup;
  /** Bar index of each event (parallel to setup.events). */
  evIdx: number[];
  sweepIdx: number;
  createdIdx: number;
  shiftIdx: number;
  closeIdx: number;
  scoreIn: ScoreInput;
}

const px = (p: number) => p.toFixed(2);

/** Deterministic setup id: hash(root, direction, sweep level id, sweep bar t, entry tf). */
export function setupId(root: string, direction: string, levelId: string, sweepT: number, tf: string): string {
  return `kz_${hashId(`${root}|${direction}|${levelId}|${sweepT}|${tf}`)}`;
}

/** Collapse sweeps of several levels by the same bar into one: the most important level wins. */
function groupSweeps(sweeps: readonly SweepEx[], cfg: ResolvedConfig): SweepEx[] {
  const allowed = new Set(cfg.sweepableLevels);
  const groups = new Map<string, SweepEx>();
  const order: string[] = [];
  for (const s of sweeps) {
    if (!allowed.has(s.level.kind)) continue;
    const key = `${s.idx}|${s.reclaimIdx}|${s.side}`;
    const cur = groups.get(key);
    if (!cur) {
      groups.set(key, s);
      order.push(key);
      continue;
    }
    const ia = cfg.levelImportance[s.level.kind] ?? 0;
    const ib = cfg.levelImportance[cur.level.kind] ?? 0;
    // Higher importance wins; tie → the deeper level (furthest liquidity), then id for stability.
    const deeper = s.side === 'buy' ? s.level.price > cur.level.price : s.level.price < cur.level.price;
    if (ia > ib || (ia === ib && (deeper || (s.level.price === cur.level.price && s.level.id < cur.level.id)))) groups.set(key, s);
  }
  return order.map((k) => groups.get(k)!);
}

export function runSetups(ctx: RootCtx, tfc: TfCtx, other: RootCtx | null, cfg: ResolvedConfig): Setup[] {
  const sims: Sim[] = [];
  for (const sw of groupSweeps(tfc.sweeps, cfg)) {
    const session = sessionAt(sw.t, cfg.sessions);
    const inKz = !!session?.killzone;
    if (cfg.killzoneOnly && !inKz) continue;
    const sim = simulate(ctx, tfc, other, cfg, sw, session?.name ?? null, session?.label ?? null, inKz,
      inKz && cfg.expireAtKillzoneEnd && session ? (sessionInstance(sw.t, session)?.end ?? Infinity) : Infinity);
    // A newer sweep in the same direction replaces an older setup still waiting for its MSS
    // (TJR: trade the latest raid; the old idea's extreme has been exceeded or re-tested).
    for (const prev of sims) {
      if (prev.setup.direction !== sim.setup.direction) continue;
      if (prev.shiftIdx <= sim.createdIdx || prev.closeIdx <= sim.createdIdx) continue;
      supersede(prev, sim, tfc);
    }
    sims.push(sim);
  }
  return sims.map((s) => s.setup);
}

function supersede(prev: Sim, by: Sim, tfc: TfCtx): void {
  const at = by.createdIdx;
  const keep = prev.evIdx.filter((i) => i <= at).length;
  prev.setup.events.length = keep;
  prev.evIdx.length = keep;
  const t = tfc.bars[at].t;
  prev.setup.events.push({ t, stage: 'expired', note: `Superseded by sweep of ${by.setup.sweep.level.label ?? by.setup.sweep.level.kind}` });
  prev.evIdx.push(at);
  prev.setup.stage = 'expired';
  prev.setup.closedAt = t;
  prev.setup.updatedAt = t;
  prev.closeIdx = at;
  delete prev.setup.mfe;
  delete prev.setup.mae;
}

function simulate(
  ctx: RootCtx, tfc: TfCtx, other: RootCtx | null, cfg: ResolvedConfig, sw: SweepEx,
  sessionName: Setup['session'], sessionLabel: string | null, inKz: boolean, kzEnd: number,
): Sim {
  const { bars, tfMs } = tfc;
  const tick = ctx.tick;
  const bear = sw.side === 'buy';
  const direction: 'long' | 'short' = bear ? 'short' : 'long';
  const r = sw.reclaimIdx;
  const reclaimClose = bars[r].t + tfMs;
  const lvl = sw.level;
  const lvlName = lvl.label ?? lvl.kind;

  const smt: SmtDivergence | null = other
    ? smtForSweep(sw, reclaimClose, { root: other.root, bars1m: other.bars1m, levels: other.levels, tick: other.tick }, cfg.smtWindowBars)
    : null;
  const bias: Bias = biasAt(ctx.biasTrends, ctx.levels, reclaimClose, bars[r].c);
  const scoreIn: ScoreInput = { levelKind: lvl.kind, levelLabel: lvlName, sessionLabel, inKillzone: inKz, smt: !!smt, bias, direction };
  const sc = scoreSetup(scoreIn, cfg);

  const setup: Setup = {
    id: setupId(ctx.root, direction, lvl.id, sw.t, tfc.tf),
    root: ctx.root,
    tf: tfc.tf,
    direction,
    stage: 'swept',
    createdAt: bars[r].t,
    updatedAt: bars[r].t,
    sweep: publicSweep(sw),
    targets: [],
    session: sessionName,
    smt,
    bias,
    score: sc.score,
    scoreBreakdown: sc.breakdown,
    quality: bars[sw.idx].quality,
    tradingDate: tradingDateOf(sw.t),
    events: [],
  };
  const sim: Sim = { setup, evIdx: [], sweepIdx: sw.idx, createdIdx: r, shiftIdx: Infinity, closeIdx: Infinity, scoreIn };
  const ev = (i: number, stage: SetupStage, note: string, price?: number) => {
    const e: SetupEvent = { t: bars[i].t, stage, note };
    if (price !== undefined) e.price = price;
    setup.events.push(e);
    sim.evIdx.push(i);
    setup.stage = stage;
    setup.updatedAt = bars[i].t;
    if (TERMINAL.has(stage)) {
      setup.closedAt = bars[i].t;
      sim.closeIdx = i;
    }
  };
  ev(r, 'swept', `Swept ${lvlName} ${px(lvl.price)} (${bear ? 'high' : 'low'} ${px(sw.extreme)})${smt ? `; SMT: ${smt.laggard} failed to confirm` : ''}`, sw.extreme);

  let extreme = sw.extreme;
  // Furthest price reached *away* from the swept level since the sweep (the displacement leg end).
  let legExt = bear ? Infinity : -Infinity;
  for (let k = sw.idx; k <= r; k++) legExt = bear ? Math.min(legExt, bars[k].l) : Math.max(legExt, bars[k].h);
  let quality: DataQuality = bars[sw.idx].quality;
  for (let k = sw.idx + 1; k <= r; k++) quality = worstQuality(quality, bars[k].quality);

  let shiftDisp = 0;
  let armIdx = -1;
  let trigIdx = -1;
  let trigDayEnd = Infinity;
  let zone: { kind: EntryZoneKind; top: number; bottom: number; refId: string } | null = null;
  let entry = 0;
  let stop = 0;
  let t1 = 0;
  let mfe = 0;
  let mae = 0;

  const close = (i: number, stage: 'won' | 'lost', exit: number, note: string) => {
    const risk = Math.abs(entry - stop);
    const pts = bear ? entry - exit : exit - entry;
    setup.exitPrice = exit;
    setup.resultR = Math.round((pts / risk) * 100) / 100;
    setup.mfe = Math.max(mfe, pts);
    setup.mae = mae;
    ev(i, stage, note, exit);
  };

  for (let i = r; i < bars.length && !TERMINAL.has(setup.stage); i++) {
    const b = bars[i];
    if (i > r) {
      quality = worstQuality(quality, b.quality);
      legExt = bear ? Math.min(legExt, b.l) : Math.max(legExt, b.h);
    }
    const stage = setup.stage;

    // Killzone over: an idea that has not triggered is stale (ICT: setups are time-bound).
    if (i > r && stage !== 'triggered' && b.t >= kzEnd) {
      ev(i, 'expired', `Killzone ended before ${stage === 'armed' ? 'entry' : 'the setup completed'}`);
      break;
    }

    if (stage === 'swept') {
      if (i > r) {
        if (bear ? b.h > extreme : b.l < extreme) extreme = bear ? b.h : b.l;
        if (cfg.invalidateOnLevelClose && (bear ? b.c > lvl.price : b.c < lvl.price)) {
          ev(i, 'invalidated', `Closed back ${bear ? 'above' : 'below'} ${lvlName}: a run, not a sweep`, b.c);
          break;
        }
      }
      const brk = (tfc.breaksAt.get(i) ?? []).find((x) => x.dir === (bear ? 'bear' : 'bull') && x.displacement);
      if (brk) {
        setup.shift = { ...publicBreak(brk), kind: 'MSS' };
        sim.shiftIdx = i;
        shiftDisp = brk.strength;
        scoreIn.dispStrength = shiftDisp;
        const s1 = scoreSetup(scoreIn, cfg);
        setup.score = s1.score;
        setup.scoreBreakdown = s1.breakdown;
        ev(i, 'shifted', `MSS ${bear ? 'down' : 'up'}: closed through ${px(brk.level)} with displacement (${brk.strength.toFixed(1)}× ATR)`, b.c);
      } else if (i - sw.idx >= cfg.maxBarsToShift) {
        ev(i, 'expired', `No MSS within ${cfg.maxBarsToShift} bars`);
        break;
      }
    }

    if (setup.stage === 'shifted') {
      if (i > sim.shiftIdx && (bear ? b.c > extreme : b.c < extreme)) {
        ev(i, 'invalidated', `Closed beyond the sweep extreme ${px(extreme)} before arming`, b.c);
        break;
      }
      // FVG preferred; the leg's own gap confirms one bar after the break, so IFVG waits one bar.
      zone = findZone(tfc, sw, i, bear, i > sim.shiftIdx);
      if (!zone && i - sim.shiftIdx >= cfg.maxBarsToArm && setup.shift) {
        zone = { kind: 'BOS_RETEST', top: setup.shift.level, bottom: setup.shift.level, refId: setup.shift.id };
      }
      if (zone) {
        armIdx = i;
        const armed = arm(ctx, tfc, cfg, i, bear, zone, extreme, legExt, tick);
        entry = armed.entry;
        stop = armed.stop;
        setup.entryZone = zone;
        setup.entry = entry;
        setup.stop = stop;
        setup.targets = armed.targets;
        const atr = tfc.atr[i] || 1;
        Object.assign(scoreIn, { dispStrength: shiftDisp, zoneKind: zone.kind, zoneAtr: (zone.top - zone.bottom) / atr, rr: armed.rr });
        const s2 = scoreSetup(scoreIn, cfg);
        setup.score = s2.score;
        setup.scoreBreakdown = s2.breakdown;
        if (armed.rr !== undefined) setup.rr = armed.rr;
        const reject = armed.targets.length === 0
          ? 'No untaken opposing liquidity to target'
          : armed.rr! < cfg.minRR
            ? `R:R ${armed.rr!.toFixed(2)} below minimum ${cfg.minRR}`
            : cfg.requireSmt && !smt
              ? 'SMT divergence required'
              : cfg.requireBias && bias !== (bear ? 'bear' : 'bull')
                ? `HTF bias ${bias} does not support a ${direction}`
                : null;
        if (reject) {
          ev(i, 'invalidated', reject);
          break;
        }
        t1 = armed.targets[0].price;
        ev(i, 'armed', `Armed ${direction} at ${zone.kind} ${px(zone.bottom)}–${px(zone.top)}: entry ${px(entry)}, stop ${px(stop)}, T1 ${px(t1)} (${armed.targets[0].label}), R:R ${armed.rr!.toFixed(1)}`, entry);
        continue;
      }
    }

    if (setup.stage === 'armed' && i > armIdx) {
      const hitEntry = bear ? b.h >= entry : b.l <= entry;
      if (hitEntry) {
        trigIdx = i;
        trigDayEnd = tradingDayOf(b.t).end;
        ev(i, 'triggered', `Entry ${px(entry)} filled`, entry);
        mae = Math.max(0, bear ? b.h - entry : entry - b.l);
        mfe = Math.max(0, bear ? entry - b.c : b.c - entry);
        if (bear ? b.h >= stop : b.l <= stop) {
          close(i, 'lost', stop, `Stopped at ${px(stop)} on the entry bar (-1R)`);
          break;
        }
        if (cfg.closeAtDayEnd && b.t + tfMs >= trigDayEnd) {
          const pnl = bear ? entry - b.c : b.c - entry;
          close(i, pnl > 0 ? 'won' : 'lost', b.c, `Closed at day end ${px(b.c)}`);
        }
        continue;
      }
      if (bear ? b.l <= t1 : b.h >= t1) {
        ev(i, 'expired', `Target ${px(t1)} reached without a retrace to entry`);
        break;
      }
      if (bear ? b.c > zone!.top : b.c < zone!.bottom) {
        ev(i, 'invalidated', `${zone!.kind} closed through before entry`, b.c);
        break;
      }
      if (i - armIdx >= cfg.maxBarsToTrigger) {
        ev(i, 'expired', `Not triggered within ${cfg.maxBarsToTrigger} bars`);
        break;
      }
      continue;
    }

    if (setup.stage === 'triggered' && i > trigIdx) {
      if (cfg.closeAtDayEnd && b.t >= trigDayEnd) {
        // Data gap across the close: exit at the first available price.
        const pnl = bear ? entry - b.o : b.o - entry;
        close(i, pnl > 0 ? 'won' : 'lost', b.o, `Closed after day end at ${px(b.o)}`);
        break;
      }
      if (bear ? b.h >= stop : b.l <= stop) {
        mae = Math.max(mae, Math.abs(stop - entry));
        close(i, 'lost', stop, `Stopped at ${px(stop)} (-1R)`);
        break;
      }
      if (bear ? b.l <= t1 : b.h >= t1) {
        mae = Math.max(mae, bear ? b.h - entry : entry - b.l);
        close(i, 'won', t1, `Target 1 ${px(t1)} hit`);
        break;
      }
      mae = Math.max(mae, bear ? b.h - entry : entry - b.l);
      mfe = Math.max(mfe, bear ? entry - b.l : b.h - entry);
      if (cfg.closeAtDayEnd && b.t + tfMs >= trigDayEnd) {
        const pnl = bear ? entry - b.c : b.c - entry;
        close(i, pnl > 0 ? 'won' : 'lost', b.c, `Closed at day end ${px(b.c)}`);
        break;
      }
    }
  }

  if (setup.stage === 'triggered') {
    setup.mfe = mfe;
    setup.mae = mae;
  }
  setup.quality = quality;
  return sim;
}

/**
 * Entry zone at bar i (TJR "enter on the retrace into the FVG"):
 *  1. A same-direction FVG created by the leg since the sweep, still open (not filled/inverted).
 *     The largest gap wins (most displacement); ties → the latest.
 *  2. Else an opposite FVG the leg closed through (IFVG, now flipped polarity).
 */
function findZone(tfc: TfCtx, sw: SweepEx, i: number, bear: boolean, allowIfvg: boolean): { kind: EntryZoneKind; top: number; bottom: number; refId: string } | null {
  const want = bear ? 'bear' : 'bull';
  let best: FvgEx | null = null;
  const fvgs = tfc.fvgs;
  // fvgs are in confirmation order; candle 3 index ∈ [sweep idx + 1, i].
  let lo = 0;
  let hi = fvgs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (fvgs[mid].idx < sw.idx + 1) lo = mid + 1;
    else hi = mid;
  }
  for (let k = lo; k < fvgs.length && fvgs[k].idx <= i; k++) {
    const f = fvgs[k];
    if (f.dir !== want || f.midIdx < sw.idx || f.invertIdx <= i || f.fillIdx <= i) continue;
    if (!best || f.size > best.size || (f.size === best.size && f.idx > best.idx)) best = f;
  }
  if (best) return { kind: 'FVG', top: best.top, bottom: best.bottom, refId: best.id };
  if (!allowIfvg) return null;

  const inv = tfc.inversions;
  let ib: FvgEx | null = null;
  for (let k = inv.length - 1; k >= 0; k--) {
    const f = inv[k];
    if (f.invertIdx > i) continue;
    if (f.invertIdx < sw.idx) break;
    if (f.dir === want) continue; // must be the opposite polarity, now flipped
    if (!ib || f.size > ib.size) ib = f;
  }
  if (ib) return { kind: 'IFVG', top: ib.top, bottom: ib.bottom, refId: publicFvg(ib).id };
  return null;
}

/** Entry / stop / targets for an entry zone (TJR: stop beyond the sweep, target opposing liquidity). */
function arm(
  ctx: RootCtx, tfc: TfCtx, cfg: ResolvedConfig, i: number, bear: boolean,
  zone: { kind: EntryZoneKind; top: number; bottom: number },
  extreme: number, legExt: number, tick: number,
): { entry: number; stop: number; targets: SetupTarget[]; rr?: number } {
  const edge = bear ? zone.bottom : zone.top;
  const entry = cfg.entryMode === 'ce' ? roundToTick((zone.top + zone.bottom) / 2, tick) : edge;
  const stop = roundToTick(bear ? extreme + cfg.stopPadTicks * tick : extreme - cfg.stopPadTicks * tick, tick);
  const known = tfc.bars[i].t + tfc.tfMs;
  const kinds = new Set(cfg.targetLevels);
  const major = new Set(cfg.majorLevels);
  const side = bear ? 'sell' : 'buy';
  const cands: Level[] = ctx.levels.filter((l) =>
    l.side === side && kinds.has(l.kind) && levelActive(l, known) && !levelTakenBy(l, known)
    && (bear ? l.price < legExt && l.price < entry : l.price > legExt && l.price > entry));
  // Nearest first.
  cands.sort((a, b) => (bear ? b.price - a.price : a.price - b.price) || (a.id < b.id ? -1 : 1));
  const targets: SetupTarget[] = [];
  const t1 = cands[0];
  if (t1) {
    targets.push({ price: t1.price, label: t1.label ?? t1.kind, levelId: t1.id });
    const t2 = cands.find((l) => major.has(l.kind) && (bear ? l.price < t1.price : l.price > t1.price));
    if (t2) targets.push({ price: t2.price, label: t2.label ?? t2.kind, levelId: t2.id });
  }
  const risk = Math.abs(entry - stop);
  const rr = t1 && risk > 0 ? Math.round((Math.abs(t1.price - entry) / risk) * 100) / 100 : undefined;
  return { entry, stop, targets, rr };
}

