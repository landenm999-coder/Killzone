/**
 * runEngine: the whole TJR model over the bars visible at asOf. Pure and stateless:
 *  - no I/O, no clock (asOf comes from the input or the last bar);
 *  - bars after asOf are ignored, and higher-TF buckets still forming at asOf are dropped;
 *  - every list is sorted by a total order, so identical input gives byte-identical output.
 */
import {
  MINUTE_MS, type Bias, type EngineInput, type EngineSnapshot, type FVG, type Level, type Root,
  type Setup, type SmtDivergence, type StructureBreak, type Sweep, type Swing,
} from '@kz/core';
import { biasAt } from './bias';
import { resolveConfig, type ResolvedConfig } from './config';
import { buildRootCtx, visibleBars, type RootCtx } from './context';
import { fvgAsOf } from './fvg';
import { levelActive } from './levels';
import { sessionAt } from './sessions';
import { runSetups } from './setups';
import { smtForSweep } from './smt';
import { publicBreak } from './structure';
import { publicSweep } from './sweeps';
import { publicSwing } from './swings';

const ROOT_ORDER: Root[] = ['NQ', 'ES'];

/** Default asOf: the close of the latest bar across roots. */
export function defaultAsOf(input: EngineInput): number {
  let asOf = 0;
  for (const r of ROOT_ORDER) {
    const bars = input.bars[r];
    if (bars?.length) asOf = Math.max(asOf, bars[bars.length - 1].t + MINUTE_MS);
  }
  return asOf;
}

export interface EngineRun {
  snapshot: EngineSnapshot;
  ctxs: RootCtx[];
  cfg: ResolvedConfig;
}

/** Engine run that also exposes the per-root contexts (for the backtester and tests). */
export function runEngineDetailed(input: EngineInput): EngineRun {
  const cfg = resolveConfig(input.config);
  const asOf = input.asOf ?? defaultAsOf(input);
  const ctxs: RootCtx[] = [];
  for (const root of ROOT_ORDER) {
    const bars = visibleBars(input.bars[root], asOf);
    if (bars.length > 0) ctxs.push(buildRootCtx(root, bars, cfg, asOf));
  }
  const otherOf = (c: RootCtx) => ctxs.find((x) => x.root !== c.root) ?? null;

  const setups: Setup[] = [];
  for (const ctx of ctxs) {
    for (const tf of cfg.entryTimeframes) {
      const tfc = ctx.tfs.get(tf);
      if (tfc) setups.push(...runSetups(ctx, tfc, otherOf(ctx), cfg));
    }
  }
  setups.sort((a, b) => a.createdAt - b.createdAt || cmp(a.root, b.root) || cmp(a.tf, b.tf) || cmp(a.id, b.id));

  const since = asOf - cfg.snapshotLookbackMin * MINUTE_MS;
  const levels: Level[] = [];
  const swings: Swing[] = [];
  const fvgs: FVG[] = [];
  const breaks: StructureBreak[] = [];
  const sweeps: Sweep[] = [];
  const smt: SmtDivergence[] = [];
  const bias: Partial<Record<Root, Bias>> = {};

  for (const ctx of ctxs) {
    for (const l of ctx.levels) if (levelActive(l, asOf)) levels.push(l);
    for (const tf of cfg.snapshotSwingTfs) {
      const c = ctx.tfs.get(tf);
      if (c) for (const s of c.swings) if (s.confirmedAt >= since) swings.push(publicSwing(s));
    }
    const breakTfs = new Set([...cfg.entryTimeframes, ...cfg.biasTimeframes]);
    for (const tf of breakTfs) {
      const c = ctx.tfs.get(tf);
      if (c) for (const b of c.breaks) if (b.t >= since) breaks.push(publicBreak(b));
    }
    for (const tf of cfg.entryTimeframes) {
      const c = ctx.tfs.get(tf);
      if (!c) continue;
      const last = c.bars.length - 1;
      for (const f of c.fvgs) if (f.confirmedAt >= since) fvgs.push(fvgAsOf(f, last));
      for (const s of c.sweeps) if (s.t >= since) sweeps.push(publicSweep(s));
    }
    // SMT list: evaluated on 1m sweeps of session/day/week levels (the ones SMT is read against).
    const other = otherOf(ctx);
    const c1 = ctx.tfs.get('1m');
    if (other && c1) {
      const major = new Set(cfg.majorLevels);
      for (const s of c1.sweeps) {
        if (s.t < since || !major.has(s.level.kind)) continue;
        const d = smtForSweep(s, c1.bars[s.reclaimIdx].t + MINUTE_MS, { root: other.root, bars1m: other.bars1m, levels: other.levels, tick: other.tick }, cfg.smtWindowBars);
        if (d) smt.push(d);
      }
    }
    const lastBar = ctx.bars1m[ctx.bars1m.length - 1];
    bias[ctx.root] = biasAt(ctx.biasTrends, ctx.levels, asOf, lastBar.c);
  }

  levels.sort((a, b) => a.formedAt - b.formedAt || cmp(a.id, b.id));
  swings.sort((a, b) => a.t - b.t || cmp(a.root, b.root) || cmp(a.tf, b.tf) || cmp(a.type, b.type));
  fvgs.sort((a, b) => a.t - b.t || cmp(a.id, b.id));
  breaks.sort((a, b) => a.t - b.t || cmp(a.id, b.id));
  sweeps.sort((a, b) => a.t - b.t || cmp(a.id, b.id));
  smt.sort((a, b) => a.t - b.t || cmp(a.leader, b.leader) || cmp(a.note, b.note));

  const snapshot: EngineSnapshot = {
    asOf,
    levels, swings, fvgs, breaks, sweeps, smt, bias,
    session: sessionAt(asOf, cfg.sessions)?.name ?? null,
    setups,
  };
  return { snapshot, ctxs, cfg };
}

/** Run the TJR model. Pure and deterministic; see module docs. */
export function runEngine(input: EngineInput): EngineSnapshot {
  return runEngineDetailed(input).snapshot;
}

function cmp(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
