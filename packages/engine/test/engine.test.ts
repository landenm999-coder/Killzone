/** Engine-level guarantees: determinism, idempotency, no lookahead, speed. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_ENGINE_CONFIG, runEngine, runEngineDetailed } from '@kz/engine';
import { MINUTE_MS, TF_MS, type EngineSnapshot, type Setup } from '@kz/core';
import { et, loadFixtures } from './helpers';

const fx = loadFixtures();
const input = { bars: { NQ: fx.NQ, ES: fx.ES }, config: DEFAULT_ENGINE_CONFIG };

describe('determinism', () => {
  it('same input → identical output (ids, ordering, values)', () => {
    const a = runEngine(input);
    const b = runEngine({ bars: { NQ: structuredClone(fx.NQ), ES: structuredClone(fx.ES) }, config: structuredClone(DEFAULT_ENGINE_CONFIG) });
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
  it('unsorted or duplicated input bars give the same result', () => {
    const a = runEngine(input);
    const shuffled = [...fx.NQ].reverse();
    shuffled.push(fx.NQ[100]);
    expect(JSON.stringify(runEngine({ ...input, bars: { NQ: shuffled, ES: fx.ES } }))).toBe(JSON.stringify(a));
  });
  it('asOf defaults to the last bar close; bars after asOf are ignored', () => {
    const a = runEngine(input);
    expect(a.asOf).toBe(fx.NQ.at(-1)!.t + MINUTE_MS);
    const cut = et('2026-11-05', '10:30');
    const withFuture = runEngine({ ...input, asOf: cut });
    const truncated = runEngine({ ...input, bars: { NQ: fx.NQ.filter((b) => b.t < cut), ES: fx.ES.filter((b) => b.t < cut) } });
    expect(JSON.stringify(withFuture)).toBe(JSON.stringify(truncated));
  });
  it('a single root works (no SMT)', () => {
    const s = runEngine({ ...input, bars: { NQ: fx.NQ } });
    expect(s.setups.every((x) => x.root === 'NQ' && x.smt === null)).toBe(true);
    expect(runEngine({ ...input, bars: {} }).setups).toEqual([]);
  });
});

/** Setup as it must have looked at asOf, derived from a later run (events known by asOf only). */
function prefixView(s: Setup, asOf: number) {
  const tf = TF_MS[s.tf];
  const events = s.events.filter((e) => e.t + tf <= asOf);
  return { id: s.id, stages: events.map((e) => e.stage), notes: events.map((e) => e.note) };
}

describe('no lookahead', () => {
  const laterRun = runEngineDetailed(input);
  const later = laterRun.snapshot;
  const allLevels = new Map(laterRun.ctxs.flatMap((c) => c.levels).map((l) => [l.id, l]));
  const checkpoints = [
    ...fx.manifest.plants.flatMap((p) => [p.sweepT + MINUTE_MS, p.sweepT + 3 * MINUTE_MS, p.sweepT + 6 * MINUTE_MS, p.sweepT + 12 * MINUTE_MS, p.sweepT + 40 * MINUTE_MS]),
    et('2026-10-29', '03:17'), et('2026-11-04', '14:02'), et('2026-11-10', '10:31'), et('2026-11-12', '09:59'),
  ];
  it.each(checkpoints.map((t) => [t]))('engine at asOf=%i equals the prefix of the full run', (asOf) => {
    const early: EngineSnapshot = runEngine({ ...input, asOf });
    const expected = later.setups.filter((s) => s.createdAt + TF_MS[s.tf] <= asOf).map((s) => prefixView(s, asOf));
    const got = early.setups.map((s) => ({ id: s.id, stages: s.events.map((e) => e.stage), notes: s.events.map((e) => e.note) }));
    expect(got).toEqual(expected);
    // Static facts fixed at creation / arming are identical too.
    for (const s of early.setups) {
      const l = later.setups.find((x) => x.id === s.id)!;
      expect(s.sweep).toEqual(l.sweep);
      expect(s.smt).toEqual(l.smt);
      expect(s.bias).toBe(l.bias);
      if (s.entry !== undefined) expect([s.entry, s.stop, s.targets, s.rr, s.score]).toEqual([l.entry, l.stop, l.targets, l.rr, l.score]);
    }
    // Levels known at asOf are final: same price, same sweep (if already swept).
    for (const lv of early.levels) {
      const full = allLevels.get(lv.id)!;
      expect(full.price).toBe(lv.price);
      if (lv.sweptAt !== undefined) expect(full.sweptAt).toBe(lv.sweptAt);
    }
  });
});

describe('performance', () => {
  it('12 days × 2 roots of 1m bars runs well under 1s', () => {
    runEngine(input); // warm up the JIT
    const t0 = performance.now();
    runEngine(input);
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(1000);
  });
});
