/**
 * Futures symbol handling. Ported from the legacy journal (`MULT`, `cleanSym`, `autoMult`)
 * so TradingView symbols like `CME_MINI:MNQZ2026`, `NQ1!`, `MESH6` resolve to the same
 * point values the old journal used.
 */

/** Dollars per 1.0 point per contract. Legacy table, extended with tick sizes. */
export const POINT_VALUE: Record<string, number> = {
  ES: 50, MES: 5, NQ: 20, MNQ: 2, YM: 5, MYM: 0.5, RTY: 50, M2K: 5,
  CL: 1000, MCL: 100, GC: 100, MGC: 10,
};

/** Minimum price increment in points. */
export const TICK_SIZE: Record<string, number> = {
  ES: 0.25, MES: 0.25, NQ: 0.25, MNQ: 0.25, YM: 1, MYM: 1, RTY: 0.1, M2K: 0.1,
  CL: 0.01, MCL: 0.01, GC: 0.1, MGC: 0.1,
};

/** Engine root (NQ / ES) for symbols the model trades. */
const ENGINE_ROOT: Record<string, 'NQ' | 'ES'> = { NQ: 'NQ', MNQ: 'NQ', ES: 'ES', MES: 'ES' };

/** Same regex as the legacy journal: root + month code + year, or continuous `1!`. */
const CONTRACT_RE = /^([A-Z0-9]{1,4}?)(?:[FGHJKMNQUVXZ]\d{1,4}|\d!)$/;

/** Strip exchange prefix and whitespace, upper-case. `CME_MINI:mnqz2026` → `MNQZ2026`. */
export function normalizeSymbol(s: string): string {
  return String(s ?? '').toUpperCase().replace(/^.*:/, '').trim();
}

/** Contract root: `MNQZ2026` → `MNQ`, `NQ1!` → `NQ`, `AAPL` → `AAPL`. */
export function symbolRoot(s: string): string {
  const sym = normalizeSymbol(s);
  const m = sym.match(CONTRACT_RE);
  return m ? m[1] : sym;
}

/** Legacy `cleanSym`: normalised symbol + point value (1 for anything unknown, e.g. stocks). */
export function cleanSym(s: string): { sym: string; mult: number } {
  const sym = normalizeSymbol(s);
  return { sym, mult: POINT_VALUE[symbolRoot(sym)] || 1 };
}

/** Point value for a symbol, or undefined if it isn't a known future. */
export function pointValueFor(s: string): number | undefined {
  return POINT_VALUE[symbolRoot(s)];
}

export function tickSizeFor(s: string): number | undefined {
  return TICK_SIZE[symbolRoot(s)];
}

/** NQ / ES engine root for NQ, MNQ, ES, MES contracts (any expiry); null otherwise. */
export function engineRoot(s: string): 'NQ' | 'ES' | null {
  return ENGINE_ROOT[symbolRoot(s)] ?? null;
}

export function isFuture(s: string): boolean {
  return pointValueFor(s) != null;
}
