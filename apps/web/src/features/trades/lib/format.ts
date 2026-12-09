/**
 * Number / money / time formatting. Money and duration formats match the legacy journal
 * exactly (true minus sign U+2212, $ with 2 decimals under $10k, whole dollars above).
 */
import { tickSizeFor } from './instruments';

export const MINUS = '−';

/** `+$1,234.50`, `−$80.00`, `+$12,345`. sign=false drops the + (and keeps −). */
export function money(v: number, sign = true): string {
  if (!Number.isFinite(v)) return v === Infinity ? '∞' : '—';
  const a = Math.abs(v);
  const big = a >= 10000;
  const body = a.toLocaleString('en-US', { minimumFractionDigits: big ? 0 : 2, maximumFractionDigits: big ? 0 : 2 });
  // Avoid "−$0.00" for tiny negatives that round to zero.
  const zero = !big && Math.round(a * 100) === 0;
  return (v < 0 && !zero ? MINUS : sign && v > 0 && !zero ? '+' : '') + '$' + body;
}

/** Whole-dollar money for KPI headlines: `+$1,234`. Under $1k keeps cents (legacy KPI). */
export function moneyHeadline(v: number): string {
  if (Math.abs(v) < 1000) return money(v);
  return (v < 0 ? MINUS : '+') + '$' + Math.round(Math.abs(v)).toLocaleString('en-US');
}

/** Compact money for calendar cells: `+$420`, `−$1.2k`, `+$15k`. */
export function moneyShort(v: number): string {
  const a = Math.abs(v);
  return (v < 0 ? MINUS : '+') + '$' + (a >= 1000 ? (a / 1000).toFixed(a >= 10000 ? 0 : 1) + 'k' : Math.round(a));
}

/** 0.5 → `50%` */
export function pct(v: number): string {
  return Number.isFinite(v) ? Math.round(v * 100) + '%' : '—';
}

/** R multiple: `+1.25R`, `−0.80R`, `—` */
export function fmtR(r: number | null | undefined, digits = 2): string {
  if (r == null || !Number.isFinite(r)) return '—';
  return (r > 0 ? '+' : r < 0 ? MINUS : '') + Math.abs(r).toFixed(digits) + 'R';
}

/** Profit factor: `1.84`, `∞`, `—` (no trades). */
export function fmtPf(pf: number, n = 1): string {
  if (!n) return '—';
  return pf === Infinity ? '∞' : pf.toFixed(2);
}

/** Signed plain number with a real minus: `+12.5`, `−3`. */
export function signed(v: number, digits = 2): string {
  return (v > 0 ? '+' : v < 0 ? MINUS : '') + Math.abs(v).toFixed(digits);
}

/** Legacy `num`: tolerant parse of user input (`$1,250.50` → 1250.5). Empty → NaN. */
export function num(v: unknown): number {
  if (v === '' || v == null) return NaN;
  return +String(v).replace(/[,$\s]/g, '');
}

/** "HH:MM" → minutes since midnight, or null. */
export function mins(s: string | undefined | null): number | null {
  const m = /^(\d{1,2}):(\d{2})/.exec(s || '');
  return m ? +m[1] * 60 + +m[2] : null;
}

export const pad2 = (n: number) => String(n).padStart(2, '0');

/** Minutes → `45m`, `1h 05m`, `—`. */
export function dur(m: number | null | undefined): string {
  if (m == null) return '—';
  return m < 60 ? Math.round(m) + 'm' : Math.floor(m / 60) + 'h ' + pad2(Math.round(m % 60)) + 'm';
}

/** Decimal places needed to show a tick size (0.25 → 2, 0.1 → 1, 1 → 0). */
function tickDigits(tick: number): number {
  const s = String(tick);
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
}

/** Price formatted to the instrument's tick precision (`21450.25`, `5980.50`). Unknown symbols: up to 4 dp, trimmed. */
export function fmtPrice(p: number | null | undefined, symbol?: string): string {
  if (p == null || !Number.isFinite(p)) return '—';
  const tick = symbol ? tickSizeFor(symbol) : undefined;
  if (tick) return p.toLocaleString('en-US', { minimumFractionDigits: tickDigits(tick), maximumFractionDigits: tickDigits(tick), useGrouping: false });
  return String(+p.toFixed(4));
}

/** Price distance in points (`12.25 pts`) and ticks for a symbol. */
export function points(a: number, b: number): number {
  return Math.abs(a - b);
}

export function ticks(distance: number, symbol: string): number | null {
  const tick = tickSizeFor(symbol);
  return tick ? Math.round(Math.abs(distance) / tick) : null;
}

/** `12.25 pts · 49t` for futures, `1.20` otherwise. */
export function fmtPoints(distance: number, symbol: string): string {
  const t = ticks(distance, symbol);
  const p = +Math.abs(distance).toFixed(4);
  return t == null ? String(p) : `${p} pts · ${t}t`;
}

/** Signed points at the instrument's tick precision: `+42.50`, `−13.00`. */
export function fmtSignedPts(v: number, symbol?: string): string {
  if (!Number.isFinite(v)) return '—';
  return (v > 0 ? '+' : v < 0 ? MINUS : '') + fmtPrice(Math.abs(v), symbol);
}

/** Signed points move for a trade direction: long exit-entry, short entry-exit. */
export function signedPoints(entry: number, exit: number, side: 'Long' | 'Short'): number {
  return (exit - entry) * (side === 'Short' ? -1 : 1);
}

/** Tone helper for colouring money/direction. */
export function tone(v: number | null | undefined): 'pos' | 'neg' | 'flat' {
  if (v == null || !Number.isFinite(v) || v === 0) return 'flat';
  return v > 0 ? 'pos' : 'neg';
}
