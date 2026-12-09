/**
 * Deterministic fallback market generator for demo mode, used only when no fixtures are available.
 * Produces correlated NQ/ES 1m bars for several Globex days with a planted London-low sweep → reversal in NY AM.
 */
import type { Bar, Root } from '@kz/core';
import { etToUtc, MINUTE, DAY, etClock, roundToTick } from '@kz/data';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let x = s;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(r: () => number): number {
  const u = Math.max(1e-9, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

/** Volatility multiplier by ET time of day. */
function volAt(t: number): number {
  const c = etClock(t);
  const m = c.hh * 60 + c.mm;
  if (m >= 570 && m < 630) return 2.2; // NY open
  if (m >= 630 && m < 720) return 1.4;
  if (m >= 720 && m < 810) return 0.8;
  if (m >= 810 && m < 960) return 1.1;
  if (m >= 120 && m < 300) return 1.0; // London
  if (m >= 480 && m < 570) return 1.2;
  return 0.5;
}

export interface GeneratedDay {
  bars: Record<Root, Bar[]>;
  /** Replay day calendar date (ET) the planted setup is on. */
  date: string;
  replayStart: number;
  replayEnd: number;
}

/** @param endDate ET calendar date (YYYY-MM-DD) of the replay day; defaults to a fixed date for determinism. */
export function generateDemoMarket(endDate = '2026-12-04', days = 6, seed = 7): GeneratedDay {
  const r = rng(seed);
  const [y, m, d] = endDate.split('-').map(Number);
  // Collect trading days ending at endDate (Mon–Fri).
  const dates: Array<[number, number, number]> = [];
  for (let k = 0; dates.length < days; k++) {
    const dt = new Date(Date.UTC(y, m - 1, d - k));
    const dow = dt.getUTCDay();
    if (dow >= 1 && dow <= 5) dates.unshift([dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate()]);
  }
  const nq: Bar[] = [];
  const es: Bar[] = [];
  let pn = 21400, pe = 6050;
  for (const [yy, mm, dd] of dates) {
    const prev = new Date(Date.UTC(yy, mm - 1, dd - 1));
    const start = etToUtc(prev.getUTCFullYear(), prev.getUTCMonth() + 1, prev.getUTCDate(), 18, 0);
    const end = etToUtc(yy, mm, dd, 17, 0);
    const isLast = yy === y && mm === m && dd === d;
    const londonEnd = etToUtc(yy, mm, dd, 5, 0);
    let lonLow = Infinity;
    let planted = 0;
    for (let t = start; t < end; t += MINUTE) {
      const vol = volAt(t);
      const z = gauss(r);
      let drift = 0;
      if (isLast) {
        const c = etClock(t);
        const mins = c.hh * 60 + c.mm;
        if (t < londonEnd && c.hh >= 2) lonLow = Math.min(lonLow, pn);
        // 09:35–09:47 bleed into London low, 09:48 sweep, 09:49–09:52 displacement up, then trend.
        if (mins >= 575 && mins < 588 && Number.isFinite(lonLow)) drift = (lonLow + 2 - pn) / Math.max(1, 588 - mins);
        if (mins === 588 && Number.isFinite(lonLow)) drift = lonLow + 4 - pn;
        if (mins >= 589 && mins < 593) drift = 9;
        if (mins >= 596 && mins < 600) drift = -3;
        if (mins >= 600 && mins < 660) drift = 1.1;
        if (mins === 588) planted = 1;
      }
      const dn = planted === 1 ? drift : drift + z * 4.5 * vol;
      const de = (dn / pn) * pe * 1.02 + gauss(r) * 0.25 * vol;
      const make = (p: number, delta: number, scale: number): Bar => {
        const o = p;
        const c = p + delta;
        const wick = Math.abs(gauss(r)) * scale * vol;
        const wick2 = Math.abs(gauss(r)) * scale * vol;
        let h = Math.max(o, c) + wick;
        let l = Math.min(o, c) - wick2;
        if (planted === 1 && scale > 1) { l = Math.min(l, lonLow - 10); planted = 2; }
        h = roundToTick(h, 0.25); l = roundToTick(l, 0.25);
        return { t, o: roundToTick(o, 0.25), h, l, c: roundToTick(c, 0.25), v: Math.round(200 + 800 * vol * r()) };
      };
      const bn = make(pn, dn, 2.2);
      const be = make(pe, de, 0.5);
      nq.push(bn); es.push(be);
      pn = bn.c; pe = be.c;
    }
  }
  return {
    bars: { NQ: nq, ES: es },
    date: endDate,
    replayStart: etToUtc(y, m, d, 8, 45),
    replayEnd: etToUtc(y, m, d, 16, 0),
  };
}

export const DEMO_DAY_MS = DAY;
