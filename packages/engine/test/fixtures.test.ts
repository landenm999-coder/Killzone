/** Integration: every planted setup in fixtures/manifest.json is found with the right story; non-setups are not. */
import { describe, expect, it } from 'vitest';
import { DEFAULT_ENGINE_CONFIG, runEngine } from '@kz/engine';
import { MINUTE_MS, type Setup } from '@kz/core';
import { loadFixtures, type ManifestPlant } from './helpers';

const fx = loadFixtures();
const input = { bars: { NQ: fx.NQ, ES: fx.ES } };
const def = runEngine({ ...input, config: DEFAULT_ENGINE_CONFIG });
const anyKz = runEngine({ ...input, config: { ...DEFAULT_ENGINE_CONFIG, killzoneOnly: false } });
const find = (setups: Setup[], p: ManifestPlant) => setups.find((s) => s.root === 'NQ' && s.tf === '1m' && s.sweep.t === p.sweepT);

describe('fixtures', () => {
  it('cover 12 trading days of ETH data for all four symbols', () => {
    expect(fx.manifest.days).toHaveLength(12);
    expect(fx.NQ.length).toBe(12 * 23 * 60);
    expect(fx.ES.length).toBe(fx.NQ.length);
    expect(fx.QQQ.length).toBeGreaterThan(10_000);
    expect(fx.manifest.plants.length).toBeGreaterThanOrEqual(8);
  });
});

describe('planted setups', () => {
  for (const p of fx.manifest.plants) {
    describe(p.id, () => {
      const s = find(p.flaggedByDefault ? def.setups : anyKz.setups, p)!;
      it('is detected on the right level, direction and stage path', () => {
        expect(s).toBeDefined();
        expect(s.direction).toBe(p.direction);
        expect(s.sweep.level.kind).toBe(p.levelKind);
        expect(s.sweep.level.price).toBe(p.levelPrice);
        expect(s.events.map((e) => e.stage)).toEqual(p.expected.stages);
        expect(s.stage).toBe(p.expected.final);
      });
      it('has the planted entry, stop and target', () => {
        if (p.entry === null) return;
        expect(s.entry).toBe(p.entry);
        expect(s.stop).toBe(p.stop);
        expect(s.entryZone).toMatchObject({ kind: 'FVG', ...p.zone });
        expect(s.targets[0].price).toBe(p.target1);
        expect(s.rr!).toBeGreaterThanOrEqual(DEFAULT_ENGINE_CONFIG.minRR);
        expect(s.shift?.kind).toBe('MSS');
        expect(s.shift?.displacement).toBe(true);
      });
      it('SMT flag matches the plant', () => {
        expect(!!s.smt).toBe(p.smt);
        if (p.smt) expect(s.smt).toMatchObject({ leader: 'NQ', laggard: 'ES', dir: p.direction === 'short' ? 'bear' : 'bull' });
      });
      it('outcome bookkeeping', () => {
        if (p.expected.final === 'won') expect(s.exitPrice).toBe(p.target1);
        if (p.expected.final === 'lost') {
          expect(s.exitPrice).toBe(p.stop);
          expect(s.resultR).toBe(-1);
        }
        if (['won', 'lost', 'invalidated', 'expired'].includes(p.expected.final)) expect(s.closedAt).toBe(s.events.at(-1)!.t);
      });
    });
  }

  it('the outside-killzone plant is not flagged by default, and scores lower when allowed', () => {
    const p = fx.manifest.plants.find((x) => !x.flaggedByDefault)!;
    expect(find(def.setups, p)).toBeUndefined();
    const s = find(anyKz.setups, p)!;
    expect(s.session).toBe('nyLunch');
    expect(s.scoreBreakdown.find((i) => i.key === 'killzone')!.ok).toBe(false);
  });

  it('the invalidated plant never arms or alerts as tradeable', () => {
    const p = fx.manifest.plants.find((x) => x.expected.final === 'invalidated')!;
    const s = find(def.setups, p)!;
    expect(s.entry).toBeUndefined();
    expect(s.events.at(-1)!.note).toMatch(/not a sweep/);
  });

  it('SMT plant scores above the same pattern without SMT', () => {
    const smt = find(def.setups, fx.manifest.plants.find((x) => x.smt)!)!;
    expect(smt.scoreBreakdown.find((i) => i.key === 'smt')).toMatchObject({ ok: true, points: DEFAULT_ENGINE_CONFIG.scoreWeights.smt });
  });

  it('no other NQ 1m setup triggers within an hour of a plant', () => {
    for (const p of fx.manifest.plants) {
      const others = def.setups.filter((s) => s.root === 'NQ' && s.tf === '1m' && s.sweep.t !== p.sweepT
        && Math.abs(s.sweep.t - p.sweepT) < 60 * MINUTE_MS && s.events.some((e) => e.stage === 'triggered'));
      expect(others.map((s) => s.id)).toEqual([]);
    }
  });

  it('setup ids follow the documented hash and are unique', () => {
    const ids = def.setups.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.every((id) => /^kz_[0-9a-f]{14}$/.test(id))).toBe(true);
  });
});

describe('config switches change the model as documented', () => {
  const p1 = fx.manifest.plants[0];
  it('entryMode ce enters at the FVG midpoint', () => {
    const s = find(runEngine({ ...input, config: { ...DEFAULT_ENGINE_CONFIG, entryMode: 'ce' } }).setups, p1)!;
    expect(s.entry).toBe((p1.zone!.top + p1.zone!.bottom) / 2);
  });
  it('requireSmt: only the SMT plant still arms', () => {
    const r = runEngine({ ...input, config: { ...DEFAULT_ENGINE_CONFIG, requireSmt: true } });
    for (const p of fx.manifest.plants.filter((x) => x.flaggedByDefault && x.entry !== null)) {
      const s = find(r.setups, p)!;
      if (p.smt) expect(s.stage).toBe(p.expected.final);
      else expect(s.events.at(-1)).toMatchObject({ stage: 'invalidated', note: 'SMT divergence required' });
    }
  });
  it('entryTimeframes limits which TFs produce setups', () => {
    const r = runEngine({ ...input, config: { ...DEFAULT_ENGINE_CONFIG, entryTimeframes: ['1m'] } });
    expect(r.setups.every((s) => s.tf === '1m')).toBe(true);
  });
  it('minRR above the plant R:R rejects it at arming', () => {
    const s = find(runEngine({ ...input, config: { ...DEFAULT_ENGINE_CONFIG, minRR: 10 } }).setups, p1)!;
    expect(s.stage).toBe('invalidated');
    expect(s.events.at(-1)!.note).toMatch(/R:R .* below minimum 10/);
  });
});
