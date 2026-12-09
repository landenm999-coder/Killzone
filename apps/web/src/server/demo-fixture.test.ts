import { describe, expect, it } from 'vitest';
import type { QualifiedBar, Setup } from '@kz/core';
import { lowerBound } from '@kz/data';
import { loadDemoMarket } from './fixtures';
import { runEngine, defaultEngineConfig, hasRealEngine } from '../lib/engine-bridge';
import { diffSetups, type AlertDraft } from '../lib/alerts-diff';

describe('demo replay over the fixture day', () => {
  it('forms the planted setup live and alerts each stage once', async () => {
    process.chdir(new URL('../../../../', import.meta.url).pathname);
    const m = await loadDemoMarket();
    if (!m || !hasRealEngine()) return; // fixtures/engine not available
    const ex = (c: typeof m.bars.NQ): QualifiedBar[] => c.map(([t, o, h, l, cl, v]) => ({ t, o, h, l, c: cl, v, quality: 'replay' }));
    const NQ = ex(m.bars.NQ), ES = ex(m.bars.ES);
    const cfg = defaultEngineConfig();
    let prev = new Map<string, Setup>();
    const alerts: AlertDraft[] = [];
    // Step every 2 replay minutes to keep the test quick.
    for (let t = m.replayStart + 60 * 60_000; t <= Math.min(m.replayEnd, m.replayStart + 3 * 3_600_000); t += 120_000) {
      const snap = runEngine({ bars: { NQ: NQ.slice(0, lowerBound(NQ, t)), ES: ES.slice(0, lowerBound(ES, t)) }, config: cfg, asOf: t });
      const d = diffSetups({ prev: prev.values(), next: snap.setups, asOf: t, maxAlertAgeMs: 600_000 });
      d.upserts.forEach((u) => prev.set(u.id, u));
      alerts.push(...d.alerts);
    }
    const keys = alerts.map((a) => a.key);
    expect(new Set(keys).size).toBe(keys.length);
    const kinds = new Set(alerts.map((a) => a.kind));
    expect(kinds.has('armed')).toBe(true);
    expect(kinds.has('outcome')).toBe(true);

  }, 120_000);
});
