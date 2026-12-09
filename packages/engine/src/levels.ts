/**
 * Liquidity levels (TJR "draw on liquidity"): where resting stops sit.
 *  - Buy-side (above highs): PDH, PWH, Asia/London/NY highs, EQH, swing highs.
 *  - Sell-side (below lows): PDL, PWL, Asia/London/NY lows, EQL, swing lows.
 *  - Reference prices (side 'none'): midnight open (00:00 ET) and NY open (09:30 ET).
 *
 * A level exists only once it is final (session closed, day closed, swing confirmed): no
 * developing highs, so nothing repaints. Each level has a validity window [formedAt, validUntil)
 * and `sweptAt` = the first 1m bar that traded through it by ≥ 1 tick (liquidity taken).
 */
import {
  MINUTE_MS, addDays, dayOfWeek, etDateTimeToEpoch, etMinuteOfDay, nextTradingDate, parseHHMM, tradingDayBounds, tradingDayOf,
  tradingWeekKey, type DataQuality, type Level, type LevelKind, type LiquiditySide, type QualifiedBar,
  type Root, type SessionName, type SessionWindow, type Timeframe,
} from '@kz/core';
import type { ResolvedConfig } from './config';
import { sessionByName } from './sessions';
import type { SwingEx } from './swings';
import { worstQuality } from './resample';

interface Range {
  h: number;
  l: number;
  q: DataQuality;
}

interface DayAgg {
  date: string;
  start: number;
  end: number;
  range: Range | null;
  /** Session ranges keyed by session name, with their concrete end time. */
  sessions: Map<string, Range & { end: number }>;
  /** NY full session (nyAM start → nyPM end). */
  ny: (Range & { end: number }) | null;
  midnightOpen: { t: number; price: number; q: DataQuality } | null;
  nyOpen: { t: number; price: number; q: DataQuality } | null;
}

const SESSION_LEVEL_KINDS: Partial<Record<SessionName, { hi: LevelKind; lo: LevelKind; label: string }>> = {
  asia: { hi: 'ASIA_H', lo: 'ASIA_L', label: 'Asia' },
  london: { hi: 'LON_H', lo: 'LON_L', label: 'London' },
  nyAM: { hi: 'NY_H', lo: 'NY_L', label: 'NY AM' },
};

function extend(r: Range | null, b: QualifiedBar): Range {
  if (!r) return { h: b.h, l: b.l, q: b.quality };
  if (b.h > r.h) r.h = b.h;
  if (b.l < r.l) r.l = b.l;
  r.q = worstQuality(r.q, b.quality);
  return r;
}

function inWin(min: number, start: number, end: number): boolean {
  return end <= start ? min >= start || min < end : min >= start && min < end;
}

/** Concrete end epoch of the instance of window w that belongs to trading day `day`. */
function windowEnd(day: DayAgg, w: SessionWindow): number {
  const s = parseHHMM(w.start);
  const e = parseHHMM(w.end);
  // Windows starting at/after 18:00 begin on the calendar day before the trading date.
  const startDate = s >= 18 * 60 ? addDays(day.date, -1) : day.date;
  const endDate = e <= s ? addDays(startDate, 1) : startDate;
  return tradingDayBoundsCached(endDate, e);
}

const endCache = new Map<string, number>();
/** Epoch of ET `date` + minutes, cached (called once per session instance). */
function tradingDayBoundsCached(date: string, min: number): number {
  const k = `${date}|${min}`;
  let v = endCache.get(k);
  if (v === undefined) {
    v = etDateTimeToEpoch(date, min);
    if (endCache.size > 20_000) endCache.clear();
    endCache.set(k, v);
  }
  return v;
}

function aggregateDays(bars: readonly QualifiedBar[], cfg: ResolvedConfig): DayAgg[] {
  const days: DayAgg[] = [];
  const nyAM = sessionByName(cfg.sessions, 'nyAM');
  const nyPM = sessionByName(cfg.sessions, 'nyPM');
  const nyStart = nyAM ? parseHHMM(nyAM.start) : 9 * 60 + 30;
  const nyEnd = nyPM ? parseHHMM(nyPM.end) : 16 * 60;
  const wins = cfg.sessions
    .filter((w) => SESSION_LEVEL_KINDS[w.name])
    .map((w) => ({ w, start: parseHHMM(w.start), end: parseHHMM(w.end) }));
  let cur: DayAgg | null = null;
  for (const b of bars) {
    if (!cur || b.t >= cur.end || b.t < cur.start) {
      const td = tradingDayOf(b.t);
      cur = { date: td.date, start: td.start, end: td.end, range: null, sessions: new Map(), ny: null, midnightOpen: null, nyOpen: null };
      days.push(cur);
    }
    cur.range = extend(cur.range, b);
    const min = etMinuteOfDay(b.t);
    for (const { w, start, end } of wins) {
      if (!inWin(min, start, end)) continue;
      let r = cur.sessions.get(w.name);
      if (!r) {
        r = { h: b.h, l: b.l, q: b.quality, end: windowEnd(cur, w) };
        cur.sessions.set(w.name, r);
      } else extend(r, b);
    }
    if (min >= nyStart && min < nyEnd) {
      if (!cur.ny) cur.ny = { h: b.h, l: b.l, q: b.quality, end: tradingDayBoundsCached(cur.date, nyEnd) };
      else extend(cur.ny, b);
    }
    if (!cur.midnightOpen && min < 18 * 60) cur.midnightOpen = { t: b.t, price: b.o, q: b.quality };
    if (!cur.nyOpen && min >= nyStart && min < 17 * 60) cur.nyOpen = { t: b.t, price: b.o, q: b.quality };
  }
  return days;
}

function mk(root: Root, kind: LevelKind, price: number, side: LiquiditySide, formedAt: number, validUntil: number, quality: DataQuality, label: string, extra?: Partial<Level>): Level {
  return { id: `${root}:${kind}:${formedAt}`, root, kind, price, side, formedAt, validUntil, quality, label, ...extra };
}

export interface LevelInputs {
  root: Root;
  tick: number;
  bars1m: readonly QualifiedBar[];
  /** Swings + their source bars for each swing-level timeframe. */
  swingSources: { tf: Timeframe; swings: readonly SwingEx[]; bars: readonly QualifiedBar[] }[];
  asOf: number;
  cfg: ResolvedConfig;
}

export function buildLevels(inp: LevelInputs): Level[] {
  const { root, tick, bars1m, asOf, cfg } = inp;
  const out: Level[] = [];
  const days = aggregateDays(bars1m, cfg);
  const endOf = (date: string) => tradingDayBounds(date).end;

  // Day / session levels
  for (const day of days) {
    for (const [name, r] of day.sessions) {
      const k = SESSION_LEVEL_KINDS[name as SessionName];
      if (!k || r.end > asOf) continue;
      out.push(mk(root, k.hi, r.h, 'buy', r.end, day.end, r.q, `${k.label} high`));
      out.push(mk(root, k.lo, r.l, 'sell', r.end, day.end, r.q, `${k.label} low`));
    }
    if (day.ny && day.ny.end <= asOf) {
      // Prior-session NY high/low: the full NY session's extremes stay relevant into the next day.
      const until = endOf(nextTradingDate(day.date));
      out.push(mk(root, 'NY_H', day.ny.h, 'buy', day.ny.end, until, day.ny.q, 'Prior NY high'));
      out.push(mk(root, 'NY_L', day.ny.l, 'sell', day.ny.end, until, day.ny.q, 'Prior NY low'));
    }
    if (day.midnightOpen) out.push(mk(root, 'MIDNIGHT_OPEN', day.midnightOpen.price, 'none', day.midnightOpen.t, day.end, day.midnightOpen.q, 'Midnight open'));
    if (day.nyOpen) out.push(mk(root, 'NY_OPEN', day.nyOpen.price, 'none', day.nyOpen.t, day.end, day.nyOpen.q, 'NY open'));
    if (day.range && day.end <= asOf) {
      const until = endOf(nextTradingDate(day.date));
      out.push(mk(root, 'PDH', day.range.h, 'buy', day.end, until, day.range.q, 'PDH'));
      out.push(mk(root, 'PDL', day.range.l, 'sell', day.end, until, day.range.q, 'PDL'));
    }
  }

  // Week levels: the trading week ends Friday 17:00 ET.
  const weeks = new Map<string, Range>();
  for (const day of days) {
    if (!day.range) continue;
    const key = tradingWeekKey(day.date);
    const w = weeks.get(key);
    if (!w) weeks.set(key, { ...day.range });
    else {
      w.h = Math.max(w.h, day.range.h);
      w.l = Math.min(w.l, day.range.l);
      w.q = worstQuality(w.q, day.range.q);
    }
  }
  for (const [monday, w] of weeks) {
    const friday = addDays(monday, 4);
    const formedAt = endOf(friday);
    if (formedAt > asOf || dayOfWeek(friday) !== 5) continue;
    const until = endOf(addDays(friday, 7));
    out.push(mk(root, 'PWH', w.h, 'buy', formedAt, until, w.q, 'PWH'));
    out.push(mk(root, 'PWL', w.l, 'sell', formedAt, until, w.q, 'PWL'));
  }

  // Swing levels and equal highs/lows from higher-TF swings.
  const seen = new Set(out.map((l) => l.id));
  const push = (l: Level) => {
    if (seen.has(l.id)) return;
    seen.add(l.id);
    out.push(l);
  };
  // Higher TF first so a 15m swing wins an id collision with a 5m one.
  const sources = [...inp.swingSources].sort((a, b) => tfRank(b.tf) - tfRank(a.tf));
  for (const src of sources) {
    for (const s of src.swings) {
      if (s.confirmedAt > asOf) continue;
      const q = src.bars[s.idx]?.quality ?? 'replay';
      const until = s.confirmedAt + cfg.swingLevelMaxAgeMin * MINUTE_MS;
      if (s.type === 'H') push(mk(root, 'SWING_H', s.price, 'buy', s.confirmedAt, until, q, `Swing high ${src.tf}`, { tf: src.tf }));
      else push(mk(root, 'SWING_L', s.price, 'sell', s.confirmedAt, until, q, `Swing low ${src.tf}`, { tf: src.tf }));
    }
  }
  // EQH/EQL from the lowest swing-level timeframe (most touches).
  const eqSrc = [...inp.swingSources].sort((a, b) => tfRank(a.tf) - tfRank(b.tf))[0];
  if (eqSrc) for (const l of equalLevels(root, tick, eqSrc, asOf, cfg)) push(l);

  trackSwept(out, bars1m, tick);
  out.sort((a, b) => a.formedAt - b.formedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return out;
}

const TF_ORDER: Timeframe[] = ['1m', '5m', '15m', '1h', '4h', '1d'];
function tfRank(tf: Timeframe): number {
  return TF_ORDER.indexOf(tf);
}

/**
 * Equal highs / equal lows (ICT "relatively equal highs/lows" = engineered liquidity): two swing
 * points within eqToleranceTicks of each other, within eqLookbackMin, with no trade through the
 * lower (for highs) of the two in between (otherwise the first one was already taken).
 */
function equalLevels(
  root: Root,
  tick: number,
  src: { tf: Timeframe; swings: readonly SwingEx[]; bars: readonly QualifiedBar[] },
  asOf: number,
  cfg: ResolvedConfig,
): Level[] {
  const out: Level[] = [];
  const tol = cfg.eqToleranceTicks * tick;
  const lookback = cfg.eqLookbackMin * MINUTE_MS;
  const highs = src.swings.filter((s) => s.type === 'H');
  const lows = src.swings.filter((s) => s.type === 'L');
  for (const [list, isHigh] of [[highs, true], [lows, false]] as const) {
    for (let j = 1; j < list.length; j++) {
      const s2 = list[j];
      if (s2.confirmedAt > asOf) break;
      for (let i = j - 1; i >= 0; i--) {
        const s1 = list[i];
        if (s2.t - s1.t > lookback) break;
        if (Math.abs(s1.price - s2.price) > tol) continue;
        // Nothing in between may trade through the nearer of the two.
        const bound = isHigh ? Math.min(s1.price, s2.price) : Math.max(s1.price, s2.price);
        let clean = true;
        for (let k = s1.idx + 1; k < s2.idx && clean; k++) {
          const b = src.bars[k];
          if (isHigh ? b.h >= bound + tick : b.l <= bound - tick) clean = false;
        }
        if (!clean) continue;
        const price = isHigh ? Math.max(s1.price, s2.price) : Math.min(s1.price, s2.price);
        const q = src.bars[s2.idx]?.quality ?? 'replay';
        const until = s2.confirmedAt + cfg.eqMaxAgeMin * MINUTE_MS;
        out.push(mk(root, isHigh ? 'EQH' : 'EQL', price, isHigh ? 'buy' : 'sell', s2.confirmedAt, until, q,
          `${isHigh ? 'Equal highs' : 'Equal lows'} ${src.tf}`, { tf: src.tf, touches: [s1.t, s2.t] }));
        break;
      }
    }
  }
  return out;
}

/** First 1m bar trading ≥ 1 tick through each level inside its validity window. */
function trackSwept(levels: Level[], bars: readonly QualifiedBar[], tick: number): void {
  for (const lv of levels) {
    if (lv.side === 'none') continue;
    let lo = 0;
    let hi = bars.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].t < lv.formedAt) lo = mid + 1;
      else hi = mid;
    }
    const until = lv.validUntil ?? Infinity;
    for (let i = lo; i < bars.length && bars[i].t < until; i++) {
      const b = bars[i];
      if (lv.side === 'buy' ? b.h >= lv.price + tick : b.l <= lv.price - tick) {
        lv.sweptAt = b.t;
        lv.sweptBy = lv.side === 'buy' ? b.h : b.l;
        break;
      }
    }
  }
}

/** Is a level live (formed, inside its window) at time t? */
export function levelActive(l: Level, t: number): boolean {
  return l.formedAt <= t && t < (l.validUntil ?? Infinity);
}

/** Was the level's liquidity already taken by time t (a bar that closed by t traded through)? */
export function levelTakenBy(l: Level, t: number): boolean {
  return l.sweptAt !== undefined && l.sweptAt + MINUTE_MS <= t;
}

/** Snapshot view of a level as known at asOf (hide a sweep that has not happened yet). */
export function levelAsOf(l: Level, asOf: number): Level {
  if (l.sweptAt !== undefined && l.sweptAt + MINUTE_MS > asOf) {
    const { sweptAt: _s, sweptBy: _b, ...rest } = l;
    return rest;
  }
  return l;
}
