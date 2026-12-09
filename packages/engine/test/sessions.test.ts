import { describe, expect, it } from 'vitest';
import { DEFAULT_SESSIONS, nextSession, sessionAt, sessionInstance } from '@kz/engine';
import { formatEt } from '@kz/core';
import { et } from './helpers';

describe('sessions', () => {
  it('maps ET times to the default windows', () => {
    const at = (d: string, t: string) => sessionAt(et(d, t), DEFAULT_SESSIONS)?.name ?? null;
    expect(at('2026-10-28', '20:00')).toBe('asia');
    expect(at('2026-10-28', '23:59')).toBe('asia');
    expect(at('2026-10-29', '00:00')).toBeNull();
    expect(at('2026-10-29', '02:00')).toBe('london');
    expect(at('2026-10-29', '04:59')).toBe('london');
    expect(at('2026-10-29', '08:30')).toBe('nyPre');
    expect(at('2026-10-29', '09:30')).toBe('nyAM');
    expect(at('2026-10-29', '11:29')).toBe('nyAM');
    expect(at('2026-10-29', '11:45')).toBeNull();
    expect(at('2026-10-29', '12:00')).toBe('nyLunch');
    expect(at('2026-10-29', '13:30')).toBe('nyPM');
    expect(at('2026-10-29', '16:00')).toBeNull();
  });
  it('is DST-correct (same ET wall time, different UTC)', () => {
    expect(sessionAt(et('2026-10-30', '09:30'), DEFAULT_SESSIONS)?.name).toBe('nyAM');
    expect(sessionAt(et('2026-11-02', '09:30'), DEFAULT_SESSIONS)?.name).toBe('nyAM');
    expect(et('2026-11-02', '09:30') - et('2026-10-30', '09:30')).toBe((3 * 24 + 1) * 3600_000);
  });
  it('no session while futures are closed (Friday night, Saturday)', () => {
    expect(sessionAt(et('2026-10-30', '20:30'), DEFAULT_SESSIONS)).toBeNull();
    expect(sessionAt(et('2026-10-31', '10:00'), DEFAULT_SESSIONS)).toBeNull();
    expect(sessionAt(et('2026-11-01', '20:30'), DEFAULT_SESSIONS)?.name).toBe('asia');
  });
  it('session instance across midnight', () => {
    const asia = DEFAULT_SESSIONS[0];
    const inst = sessionInstance(et('2026-10-28', '22:00'), asia)!;
    expect(formatEt(inst.start)).toBe('2026-10-28 20:00');
    expect(formatEt(inst.end)).toBe('2026-10-29 00:00');
    expect(sessionInstance(et('2026-10-29', '01:00'), asia)).toBeNull();
  });
  it('next session, including over the weekend', () => {
    const n = nextSession(et('2026-10-29', '05:00'), DEFAULT_SESSIONS);
    expect(n.session.name).toBe('nyPre');
    expect(formatEt(n.startsAt)).toBe('2026-10-29 08:30');
    const w = nextSession(et('2026-10-30', '16:30'), DEFAULT_SESSIONS);
    expect(w.session.name).toBe('asia');
    expect(formatEt(w.startsAt)).toBe('2026-11-01 20:00');
    // strictly after: at a session start, report the following one
    expect(nextSession(et('2026-10-29', '09:30'), DEFAULT_SESSIONS).session.name).toBe('nyLunch');
  });
});
