/**
 * Deterministic sample trades for demo mode: ~40 NQ/ES (and micro) trades over the four weeks
 * of trading days ending at `lastDate`, entered inside ET killzones, written in the trader's tz.
 * Prices walk from realistic NQ / ES levels; outcomes skew slightly positive with a few mistakes.
 * Pass `dates` to pin trades to specific days (e.g. the fixture days the engine replays).
 */
import type { Trade } from '@kz/core';
import { MOODS, SAMPLE_PREFIX } from './constants';
import { pad2 } from './format';
import { POINT_VALUE, TICK_SIZE } from './instruments';
import { addDays, dowOf, zonedParts, zonedToEpoch } from './time';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The last `n` weekdays ending on or before `date`, oldest first. */
export function lastWeekdays(date: string, n: number): string[] {
  const out: string[] = [];
  let d = date;
  while (out.length < n) {
    const w = dowOf(d);
    if (w !== 0 && w !== 6) out.unshift(d);
    d = addDays(d, -1);
  }
  return out;
}

const TAGS: [string, number][] = [
  ['Asia sweep + MSS', 3], ['London sweep + MSS', 4], ['PDH/PDL sweep', 2], ['FVG retrace', 2], ['IFVG', 1], ['EQH/EQL sweep', 1], ['NY open reversal', 1],
];

const NOTES_WIN = [
  'Took London low, MSS on 1m with displacement, entered the FVG at CE.',
  'Swept Asia high into PDH, SMT with ES, clean 1m shift. Held to internal low.',
  'Waited for the retrace into the 5m FVG. Partial at T1, runner to session low.',
  'Bias bull from 1h, swept sell-side, IFVG entry. Textbook.',
];
const NOTES_LOSS = [
  'Shift had no real displacement. Should have passed.',
  'Entered before the MSS confirmed. Stopped above the sweep high.',
  'Valid setup, news spike took the stop.',
  'Outside the killzone, chop. No edge there.',
];

function pick<T>(r: () => number, xs: T[]): T {
  return xs[Math.floor(r() * xs.length)];
}
function weighted(r: () => number, xs: [string, number][]): string {
  const tot = xs.reduce((s, x) => s + x[1], 0);
  let v = r() * tot;
  for (const [k, w] of xs) if ((v -= w) < 0) return k;
  return xs[0][0];
}
const roundTo = (v: number, tick: number) => Math.round(v / tick) * tick;

export interface SampleOptions {
  /** Last trading date to include (YYYY-MM-DD). */
  lastDate: string;
  /** Timezone to write trade times in. */
  tz: string;
  /** Explicit trading days to use instead of the last 20 weekdays. */
  dates?: string[];
  seed?: number;
  accountId?: string;
  now?: number;
}

export function sampleTrades(o: SampleOptions): Trade[] {
  const r = rng(o.seed ?? 20261208);
  const days = o.dates?.length ? o.dates : lastWeekdays(o.lastDate, 20);
  let nq = 21180, es = 5985;
  const out: Trade[] = [];
  for (const date of days) {
    nq += (r() - 0.45) * 120;
    es += (r() - 0.45) * 30;
    // 1–3 trades a day, about 40 over 20 days; some days flat.
    const count = r() < 0.12 ? 0 : r() < 0.55 ? 2 : r() < 0.75 ? 1 : 3;
    let etMin = 9 * 60 + 33 + Math.floor(r() * 25);
    for (let k = 0; k < count; k++) {
      const root = r() < 0.68 ? 'NQ' : 'ES';
      const micro = r() < 0.55;
      const symbol = micro ? 'M' + root : root;
      const tick = TICK_SIZE[symbol];
      const qty = micro ? pick(r, [2, 3, 5]) : 1;
      const side: Trade['side'] = r() < 0.52 ? 'Long' : 'Short';
      const dir = side === 'Long' ? 1 : -1;
      const base = root === 'NQ' ? nq : es;
      const entry = roundTo(base + (r() - 0.5) * (root === 'NQ' ? 60 : 12), tick);
      const riskPts = roundTo(root === 'NQ' ? 12 + r() * 18 : 3 + r() * 4, tick);
      const stop = entry - dir * riskPts;
      // ~55% winners at 1.5–3.2R, losers mostly full −1R, a few scratches.
      const u = r();
      const rMult = u < 0.55 ? 1.5 + r() * 1.7 : u < 0.62 ? (r() - 0.5) * 0.2 : u < 0.68 ? -(0.3 + r() * 0.5) : -1;
      const exit = roundTo(entry + dir * riskPts * rMult, tick);
      const hold = Math.round(rMult > 0 ? 6 + r() * 40 : 2 + r() * 18);
      // Mostly NY AM; occasional London (03:xx) and PM (13:4x) trades.
      const zone = r();
      const start = zone < 0.1 ? 3 * 60 + 10 + Math.floor(r() * 80) : zone < 0.2 ? 13 * 60 + 35 + Math.floor(r() * 60) : etMin;
      const entryAt = zonedToEpoch(date, `${pad2(Math.floor(start / 60))}:${pad2(start % 60)}`, 'America/New_York');
      const exitAt = entryAt + hold * 60_000;
      const ep = zonedParts(entryAt, o.tz), xp = zonedParts(exitAt, o.tz);
      const win = exit * dir > entry * dir;
      const mistakes: string[] = [];
      if (!win && r() < 0.5) mistakes.push(pick(r, ['FOMO entry', 'Chased', 'No MSS', 'Outside killzone', 'Moved stop']));
      if (win && r() < 0.12) mistakes.push('Early exit');
      if (!win && r() < 0.1) mistakes.push('Revenge trade');
      const tag = r() < 0.08 ? '' : weighted(r, TAGS);
      out.push({
        id: `${SAMPLE_PREFIX}${date}-${k}`,
        accountId: o.accountId,
        date: ep.date,
        time: ep.time,
        exitTime: xp.date === ep.date ? xp.time : undefined,
        symbol,
        side,
        qty,
        entry,
        exit,
        stop,
        fees: +(qty * (micro ? 0.74 : 2.84)).toFixed(2),
        mult: POINT_VALUE[symbol],
        setupTag: tag || undefined,
        mistakes,
        rating: mistakes.length ? 1 + Math.floor(r() * 3) : 3 + Math.floor(r() * 3),
        notes: r() < 0.6 ? (win ? pick(r, NOTES_WIN) : pick(r, NOTES_LOSS)) : undefined,
        source: 'manual',
        createdAt: o.now ?? exitAt,
      });
      etMin = start + hold + 8 + Math.floor(r() * 30);
    }
  }
  return out;
}

export interface SampleDay { date: string; plan: string; review: string; mood: string[] }

/** A few journal entries to go with the sample trades. */
export function sampleJournal(trades: Trade[], seed = 7): SampleDay[] {
  const r = rng(seed);
  const dates = [...new Set(trades.map((t) => t.date))];
  return dates.filter(() => r() < 0.55).map((date) => ({
    date,
    plan: pick(r, [
      'Bias bull. Draw on PDH. Watching Asia low for a sell-side sweep into the 9:30 open. Max loss $500.',
      'HTF bear, 1h FVG above. Want a buy-side sweep of London high then MSS down. Two trades max.',
      'Neutral. CPI at 8:30, no trades before 9:45. Only A+ sweeps of session levels.',
      'Bias bear. PWL is the draw. Short only from premium after a sweep.',
    ]),
    review: pick(r, [
      'Followed the plan. Waited for the shift, entered at CE, took T1.',
      'Forced a trade outside the killzone. Rule: flat by 11:30.',
      'Good patience on the first, chased the second. Stop after a win.',
      'Missed the London sweep setup while waiting for a better price.',
    ]),
    mood: [pick(r, MOODS), ...(r() < 0.4 ? [pick(r, MOODS)] : [])].filter((m, i, a) => a.indexOf(m) === i),
  }));
}
