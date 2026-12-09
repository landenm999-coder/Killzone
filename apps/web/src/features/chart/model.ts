import type { EngineSnapshot, LevelKind, QualifiedBar, Root, SessionWindow, Setup, Timeframe } from '@kz/core';
import { ACTIVE_STAGES } from '@kz/core';
import { sessionsBetween, SESSION_SHORT } from '@/features/desk/sessions';
import { lowerBound } from './aggregate';
import { TF_MS } from './time';
import type { OverlayModel, OvBreak, OvFvg, OvLevel, OvSession, OvSetup, OvSwing } from './overlay';

export const LEVEL_LABEL: Record<LevelKind, string> = {
  PDH: 'PDH',
  PDL: 'PDL',
  PWH: 'PWH',
  PWL: 'PWL',
  ASIA_H: 'Asia H',
  ASIA_L: 'Asia L',
  LON_H: 'Lon H',
  LON_L: 'Lon L',
  NY_H: 'NY H',
  NY_L: 'NY L',
  EQH: 'EQH',
  EQL: 'EQL',
  SWING_H: 'Swing H',
  SWING_L: 'Swing L',
  MIDNIGHT_OPEN: '00:00 open',
  NY_OPEN: '09:30 open',
};

export const STAGE_LABEL: Record<Setup['stage'], string> = {
  swept: 'Swept',
  shifted: 'Shifted',
  armed: 'Armed',
  triggered: 'Triggered',
  won: 'Won',
  lost: 'Lost',
  invalidated: 'Invalidated',
  expired: 'Expired',
};

/** Fractional logical index of time t on an aggregated bar array (works past the last bar). */
export function makeIndexer(bars: readonly QualifiedBar[], tf: Timeframe) {
  const step = TF_MS[tf];
  const n = bars.length;
  return (t: number): number => {
    if (!n) return 0;
    if (t >= bars[n - 1].t) return n - 1 + (t - bars[n - 1].t) / step;
    if (t <= bars[0].t) return (t - bars[0].t) / step;
    const i = lowerBound(bars, t + 1) - 1;
    const frac = Math.min(0.999, (t - bars[i].t) / step);
    return i + frac;
  };
}

export interface BuildArgs {
  bars: readonly QualifiedBar[];
  tf: Timeframe;
  root: Root;
  snapshot: EngineSnapshot | null;
  sessions: SessionWindow[];
  focusSetupId?: string | null;
  /** Extra setups to draw (setup detail page passes the stored setup). */
  extraSetups?: Setup[];
  /** Hide everything after this time (setup replay). */
  asOf?: number;
}

export function buildModel(a: BuildArgs): OverlayModel {
  const { bars, tf, root, snapshot: snap } = a;
  const n = bars.length;
  if (!n) return { sessions: [], levels: [], fvgs: [], swings: [], breaks: [], setups: [], lastIndex: 0, decimals: 2 };
  const idx = makeIndexer(bars, tf);
  const first = bars[0].t;
  const last = bars[n - 1].t;
  const asOf = a.asOf ?? Infinity;
  const step = TF_MS[tf];
  const within = (t: number | undefined) => t !== undefined && t <= asOf;

  const sessions: OvSession[] = [];
  for (const s of sessionsBetween(first, last, a.sessions)) {
    if (s.name === 'nyPre') continue;
    const i0 = lowerBound(bars, s.start);
    const i1 = lowerBound(bars, s.end) - 1;
    if (i1 < i0) continue;
    let hi = -Infinity;
    let lo = Infinity;
    for (let i = i0; i <= i1; i++) {
      if (bars[i].h > hi) hi = bars[i].h;
      if (bars[i].l < lo) lo = bars[i].l;
    }
    sessions.push({ label: SESSION_SHORT[s.name] ?? s.label, killzone: s.killzone, i0, i1, hi, lo });
  }

  const setupsAll = [...(snap?.setups ?? []), ...(a.extraSetups ?? [])].filter((s) => s.root === root);
  const focus = setupsAll.find((s) => s.id === a.focusSetupId) ?? null;

  const levels: OvLevel[] = [];
  for (const l of snap?.levels ?? []) {
    if (l.root !== root || l.kind === 'SWING_H' || l.kind === 'SWING_L') continue;
    if (l.formedAt > asOf) continue;
    const sweptAt = l.sweptAt !== undefined && l.sweptAt <= asOf ? l.sweptAt : undefined;
    // Drop old swept levels that ended before the data window.
    if (sweptAt !== undefined && sweptAt < first) continue;
    levels.push({
      id: l.id,
      label: LEVEL_LABEL[l.kind],
      price: l.price,
      i0: Math.max(idx(l.formedAt), -1e6),
      i1: sweptAt !== undefined ? idx(sweptAt) : null,
      swept: sweptAt !== undefined,
      ref: l.side === 'none',
      highlight: focus?.sweep.level.id === l.id,
    });
  }

  const pickTf = <T extends { tf: Timeframe; root: Root }>(items: readonly T[]): T[] => {
    const mine = items.filter((x) => x.root === root);
    const same = mine.filter((x) => x.tf === tf);
    if (same.length) return same;
    // Fall back to the finest available on coarser charts, else nothing on finer charts.
    const order: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];
    const coarser = mine.filter((x) => order.indexOf(x.tf) < order.indexOf(tf));
    const best = coarser.reduce<Timeframe | null>((acc, x) => (acc === null || order.indexOf(x.tf) > order.indexOf(acc) ? x.tf : acc), null);
    return best ? coarser.filter((x) => x.tf === best) : [];
  };

  const recentFrom = last - 400 * step;
  const zoneRef = focus?.entryZone?.refId;
  const fvgs: OvFvg[] = pickTf(snap?.fvgs ?? [])
    .filter((f) => within(f.confirmedAt) && (f.t >= recentFrom || f.id === zoneRef) && f.t >= first)
    .slice(-60)
    .map((f) => {
      const inv = f.invertedAt !== undefined && f.invertedAt <= asOf ? f.invertedAt : undefined;
      return {
        i0: idx(f.t),
        i1: inv !== undefined ? idx(inv) : null,
        top: f.top,
        bottom: f.bottom,
        ce: f.ce,
        bull: f.dir === 'bull',
        touched: f.touchedAt !== undefined && f.touchedAt <= asOf,
        inverted: inv !== undefined,
        highlight: f.id === zoneRef,
      };
    })
    // Fully mitigated old gaps are noise; keep the recent ones and the focused zone.
    .filter((f) => !f.inverted || f.highlight || (f.i1 ?? 0) > n - 1 - 120);

  const swings: OvSwing[] = pickTf(snap?.swings ?? [])
    .filter((s) => within(s.confirmedAt) && s.t >= first)
    .slice(-160)
    .map((s) => ({ i: idx(s.t), price: s.price, high: s.type === 'H' }));

  const focusShift = focus?.shift?.id;
  const breaks: OvBreak[] = pickTf(snap?.breaks ?? [])
    .filter((b) => within(b.t) && b.t >= first && (b.t >= recentFrom || b.id === focusShift))
    .slice(-40)
    .map((b) => ({ i0: idx(b.swingT), i1: idx(b.t), level: b.level, bull: b.dir === 'bull', mss: b.kind === 'MSS', highlight: b.id === focusShift }));
  if (focus?.shift && !breaks.some((b) => b.highlight) && within(focus.shift.t)) {
    const b = focus.shift;
    breaks.push({ i0: idx(b.swingT), i1: idx(b.t), level: b.level, bull: b.dir === 'bull', mss: b.kind === 'MSS', highlight: true });
  }

  const setups: OvSetup[] = [];
  for (const s of setupsAll) {
    const isFocus = s.id === focus?.id;
    if (!isFocus && !(ACTIVE_STAGES as readonly string[]).includes(s.stage)) continue;
    if (s.entry === undefined || s.stop === undefined) continue;
    if (s.createdAt > asOf) continue;
    const armedAt = s.events.find((e) => e.stage === 'armed')?.t ?? s.shift?.t ?? s.sweep.t;
    setups.push({
      id: s.id,
      focused: isFocus,
      long: s.direction === 'long',
      entry: s.entry,
      stop: s.stop,
      targets: s.targets.slice(0, 2).map((t) => ({ price: t.price, label: t.label })),
      i0: idx(armedAt),
      i1: s.closedAt !== undefined && s.closedAt <= asOf ? idx(s.closedAt) + 1 : null,
      rr: s.rr,
      stage: STAGE_LABEL[s.stage],
      zone: s.entryZone ? { top: s.entryZone.top, bottom: s.entryZone.bottom } : undefined,
      sweep: isFocus ? { i: idx(s.sweep.t), price: s.sweep.extreme, label: `${LEVEL_LABEL[s.sweep.level.kind]} swept` } : undefined,
    });
  }
  // Focused last so it paints on top.
  setups.sort((x, y) => Number(x.focused) - Number(y.focused));

  return { sessions, levels, fvgs, swings, breaks, setups, lastIndex: n - 1, decimals: 2 };
}
