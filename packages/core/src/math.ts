import type { Bar } from './types';

/** Round a price to the nearest tick (and clean floating noise). */
export function roundToTick(price: number, tick: number): number {
  const r = Math.round(price / tick) * tick;
  // Clean binary noise (e.g. 0.30000000000000004) to the tick's decimals.
  const decimals = Math.max(0, Math.ceil(-Math.log10(tick)) + 1);
  return Number(r.toFixed(decimals));
}

/** Floor / ceil to tick (useful for stops and conservative fills). */
export function floorToTick(price: number, tick: number): number {
  return roundToTick(Math.floor(price / tick + 1e-9) * tick, tick);
}
export function ceilToTick(price: number, tick: number): number {
  return roundToTick(Math.ceil(price / tick - 1e-9) * tick, tick);
}

export function clamp(x: number, lo: number, hi: number): number {
  return x < lo ? lo : x > hi ? hi : x;
}

export function mean(xs: readonly number[]): number {
  if (xs.length === 0) return NaN;
  let s = 0;
  for (const x of xs) s += x;
  return s / xs.length;
}

export function median(xs: readonly number[]): number {
  if (xs.length === 0) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** True range of bar i (uses the previous close when available). */
export function trueRange(bars: readonly Bar[], i: number): number {
  const b = bars[i];
  if (i === 0) return b.h - b.l;
  const pc = bars[i - 1].c;
  return Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc));
}

/**
 * Average true range per bar, Wilder smoothing (RMA). The first `len` values are the running
 * simple mean so early bars still get a usable value. out[i] uses only bars[0..i] (no lookahead).
 */
export function atrSeries(bars: readonly Bar[], len = 14): number[] {
  const out = new Array<number>(bars.length);
  let acc = 0;
  let prev = 0;
  for (let i = 0; i < bars.length; i++) {
    const tr = trueRange(bars, i);
    if (i < len) {
      acc += tr;
      prev = acc / (i + 1);
    } else {
      prev = (prev * (len - 1) + tr) / len;
    }
    out[i] = prev;
  }
  return out;
}

/** ATR of the last bar (convenience). */
export function atr(bars: readonly Bar[], len = 14): number {
  if (bars.length === 0) return NaN;
  const s = atrSeries(bars, len);
  return s[s.length - 1];
}

/** Index of the last element with key(el) <= x in an ascending array, or -1. */
export function lastIndexAtOrBefore<T>(arr: readonly T[], x: number, key: (el: T) => number): number {
  let lo = 0;
  let hi = arr.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (key(arr[mid]) <= x) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

/** Index of the first element with key(el) >= x in an ascending array, or arr.length. */
export function firstIndexAtOrAfter<T>(arr: readonly T[], x: number, key: (el: T) => number): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (key(arr[mid]) < x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * cyrb53: small, fast, well-distributed 53-bit string hash. Deterministic across runtimes,
 * used for stable ids (setup ids must be identical across scanner re-runs and the browser).
 */
export function hash53(str: string, seed = 0): number {
  let h1 = 0xdeadbeef ^ seed;
  let h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/** hash53 as a fixed-width 14-char hex string. */
export function hashId(str: string): string {
  return hash53(str).toString(16).padStart(14, '0');
}

/** Seeded PRNG (mulberry32), for fixtures and tests. Returns floats in [0, 1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal sample from a uniform PRNG (Box–Muller). */
export function gaussian(rand: () => number): number {
  let u = 0;
  while (u === 0) u = rand();
  const v = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
