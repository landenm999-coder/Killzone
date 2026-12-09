import { describe, expect, it } from 'vitest';
import type { NotificationSettings, Setup, SetupStage } from '@kz/core';
import { diffSetups, inQuietHours, shouldNotify } from './alerts-diff';

const T = Date.UTC(2026, 11, 4, 14, 48);
const M = 60_000;

function setup(id: string, stage: SetupStage, over: Partial<Setup> = {}): Setup {
  const order: SetupStage[] = ['swept', 'shifted', 'armed', 'triggered'];
  const upto = order.includes(stage) ? order.slice(0, order.indexOf(stage) + 1) : [...order, stage];
  const events = upto.map((s, i) => ({ t: T + i * M, stage: s, note: s, price: 21000 + i }));
  return {
    id, root: 'NQ', tf: '1m', direction: 'long', stage, createdAt: T, updatedAt: events[events.length - 1].t,
    sweep: { id: 'sw', root: 'NQ', tf: '1m', t: T, side: 'sell', extreme: 20990, reclaimedAt: T,
      level: { id: 'NQ:LON_L:1', root: 'NQ', kind: 'LON_L', price: 20995, side: 'sell', formedAt: 1, quality: 'synthetic' } },
    entry: 21002, stop: 20988, targets: [{ price: 21040, label: 'T1' }], rr: 2.7,
    session: 'nyAM', smt: null, bias: 'bull', score: 74, scoreBreakdown: [], quality: 'synthetic', events, ...over,
  };
}

describe('diffSetups', () => {
  it('alerts new setups and each stage transition exactly once', () => {
    const a = diffSetups({ prev: [], next: [setup('a', 'swept')], asOf: T + M });
    expect(a.alerts.map((x) => [x.key, x.kind])).toEqual([['a:swept', 'sweep']]);
    expect(a.alerts[0].title).toBe('NQ LON_L swept');
    const b = diffSetups({ prev: a.upserts, next: [setup('a', 'armed')], asOf: T + 3 * M });
    expect(b.alerts.map((x) => x.key)).toEqual(['a:armed']);
    expect(b.alerts[0].body).toContain('entry 21002.00 stop 20988.00 T1 21040.00');
    const c = diffSetups({ prev: b.upserts, next: [setup('a', 'armed')], asOf: T + 4 * M });
    expect(c).toEqual({ upserts: [], alerts: [] });
    const d = diffSetups({ prev: b.upserts, next: [setup('a', 'won')], asOf: T + 6 * M });
    expect(d.alerts[0]).toMatchObject({ key: 'a:won', kind: 'outcome', setupId: 'a' });
  });

  it('stores but does not alert stale transitions (cold start)', () => {
    const r = diffSetups({ prev: [], next: [setup('old', 'armed')], asOf: T + 3 * 3_600_000 });
    expect(r.upserts.length).toBe(1);
    expect(r.alerts).toEqual([]);
  });

  it('does not alert on expiry', () => {
    const r = diffSetups({ prev: [setup('e', 'armed')], next: [setup('e', 'expired')], asOf: T + 5 * M });
    expect(r.upserts[0].stage).toBe('expired');
    expect(r.alerts).toEqual([]);
  });

  it('confirms synthetic setups reproduced on delayed bars', () => {
    const r = diffSetups({ prev: [setup('c', 'armed')], next: [setup('c', 'armed', { quality: 'delayed' })], asOf: T + 12 * M });
    expect(r.upserts[0].confirmed).toBe(true);
    expect(r.alerts.map((a) => a.key)).toEqual(['c:confirmed']);
    // Stays confirmed on later scans.
    const r2 = diffSetups({ prev: r.upserts, next: [setup('c', 'triggered', { quality: 'delayed' })], asOf: T + 13 * M });
    expect(r2.upserts[0].confirmed).toBe(true);
  });

  it('flags synthetic setups that vanish once real bars cover them as diverged', () => {
    const r = diffSetups({ prev: [setup('d', 'armed')], next: [], asOf: T + 15 * M, realThrough: T + 5 * M });
    expect(r.upserts[0]).toMatchObject({ stage: 'invalidated', diverged: true });
    expect(r.alerts[0].key).toBe('d:diverged');
    // Not yet covered by real bars: leave it alone.
    expect(diffSetups({ prev: [setup('d', 'armed')], next: [], asOf: T + 5 * M, realThrough: T - M }).upserts).toEqual([]);
  });

  it('expires stale active setups without alerting', () => {
    const r = diffSetups({ prev: [setup('s', 'armed', { quality: 'delayed' })], next: [], asOf: T + 13 * 3_600_000 });
    expect(r.upserts[0].stage).toBe('expired');
    expect(r.alerts).toEqual([]);
  });
});

describe('notification filter', () => {
  const n: NotificationSettings = { push: true, sound: true, kinds: ['armed', 'trigger', 'outcome'], minScore: 60 };
  it('filters by kind, score, push flag', () => {
    expect(shouldNotify({ kind: 'armed', score: 74, t: T }, n, 'America/Denver', T)).toBe(true);
    expect(shouldNotify({ kind: 'sweep', score: 74, t: T }, n, 'America/Denver', T)).toBe(false);
    expect(shouldNotify({ kind: 'armed', score: 50, t: T }, n, 'America/Denver', T)).toBe(false);
    expect(shouldNotify({ kind: 'outcome', score: 50, t: T }, n, 'America/Denver', T)).toBe(true);
    expect(shouldNotify({ kind: 'armed', score: 90, t: T }, { ...n, push: false }, 'America/Denver', T)).toBe(false);
  });
  it('respects quiet hours in the user timezone, including overnight windows', () => {
    // 14:48Z = 07:48 Denver (MST)
    expect(inQuietHours(T, { start: '07:00', end: '08:00' }, 'America/Denver')).toBe(true);
    expect(inQuietHours(T, { start: '22:00', end: '07:30' }, 'America/Denver')).toBe(false);
    expect(inQuietHours(T, { start: '22:00', end: '08:00' }, 'America/Denver')).toBe(true);
    expect(shouldNotify({ kind: 'armed', score: 90, t: T }, { ...n, quietHours: { start: '07:00', end: '08:00' } }, 'America/Denver', T)).toBe(false);
  });
});
