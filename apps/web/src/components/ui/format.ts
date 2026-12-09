/**
 * Formatting helpers so every screen prints numbers, money and times the same way.
 * Times are shown in America/New_York (the market clock) unless a tz is given.
 */

const ET = 'America/New_York';

/** Decimals for a tick size: NQ/ES 0.25 → 2. */
export function decimalsForTick(tick = 0.25): number {
  const s = String(tick);
  const i = s.indexOf('.');
  return i < 0 ? 0 : s.length - i - 1;
}

/** 21345.25 → "21,345.25" */
export function fmtPrice(v: number | null | undefined, decimals = 2): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return v.toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** Points with sign: +12.50 / −3.25 (true minus sign). */
export function fmtPts(v: number | null | undefined, decimals = 2, signed = true): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
  if (!signed) return s;
  return v > 0 ? `+${s}` : v < 0 ? `−${s}` : s;
}

/** Money: +$1,250 / −$480.50. Cents shown only when not whole unless `cents` true. */
export function fmtMoney(v: number | null | undefined, opts: { signed?: boolean; cents?: boolean; compact?: boolean } = {}): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const { signed = true, cents, compact } = opts;
  const a = Math.abs(v);
  let body: string;
  if (compact && a >= 10_000) body = `${(a / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k`;
  else {
    const showCents = cents ?? !Number.isInteger(Math.round(a * 100) / 100);
    body = a.toLocaleString('en-US', { minimumFractionDigits: showCents ? 2 : 0, maximumFractionDigits: showCents ? 2 : 0 });
  }
  const sign = v < 0 ? '−' : signed && v > 0 ? '+' : '';
  return `${sign}$${body}`;
}

export function fmtPct(v: number | null | undefined, decimals = 1, signed = false): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const s = Math.abs(v).toFixed(decimals);
  const sign = v < 0 ? '−' : signed && v > 0 ? '+' : '';
  return `${sign}${s}%`;
}

/** R multiple: +2.4R */
export function fmtR(v: number | null | undefined, decimals = 1): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const s = Math.abs(v).toFixed(decimals);
  return `${v > 0 ? '+' : v < 0 ? '−' : ''}${s}R`;
}

/** Ratio for R:R displays: "1 : 2.6" → we print "2.6" with a leading "1:" handled by caller, or full. */
export function fmtRR(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `1:${v.toFixed(1)}`;
}

const timeFmt = new Map<string, Intl.DateTimeFormat>();
function dtf(key: string, opts: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
  let f = timeFmt.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', opts);
    timeFmt.set(key, f);
  }
  return f;
}

/** 09:42 (24h, ET) */
export function fmtTime(t: number | null | undefined, opts: { seconds?: boolean; tz?: string } = {}): string {
  if (t === null || t === undefined || !Number.isFinite(t)) return '—';
  const tz = opts.tz ?? ET;
  const key = `t|${tz}|${opts.seconds ? 1 : 0}`;
  return dtf(key, {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    second: opts.seconds ? '2-digit' : undefined,
    hourCycle: 'h23',
  }).format(t);
}

/** Tue 9 Dec */
export function fmtDate(t: number | string | null | undefined, opts: { tz?: string; year?: boolean } = {}): string {
  if (t === null || t === undefined) return '—';
  const ms = typeof t === 'string' ? Date.parse(t.length === 10 ? `${t}T12:00:00Z` : t) : t;
  if (!Number.isFinite(ms)) return '—';
  const tz = typeof t === 'string' && t.length === 10 ? 'UTC' : opts.tz ?? ET;
  const key = `d|${tz}|${opts.year ? 1 : 0}`;
  return dtf(key, { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', year: opts.year ? 'numeric' : undefined }).format(ms);
}

/** Tue 9 Dec 09:42 */
export function fmtDateTime(t: number | null | undefined, tz = ET): string {
  if (t === null || t === undefined || !Number.isFinite(t)) return '—';
  return `${fmtDate(t, { tz })} ${fmtTime(t, { tz })}`;
}

/** Compact duration: 45s, 12m, 1h 05m, 2d 3h */
export function fmtDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return '—';
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${String(m % 60).padStart(2, '0')}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** Countdown clock: 1:04:09 / 12:09 */
export function fmtCountdown(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0');
  const ss = String(sec).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

/** "3m ago", "2h ago" relative to `now` (pass live.now() in UI, never Date.now()). */
export function fmtAgo(t: number, now: number): string {
  const d = now - t;
  if (d < 45_000) return 'now';
  return `${fmtDuration(d).split(' ')[0]} ago`;
}

/** Sign → tone helper for P&L colouring. */
export function signTone(v: number | null | undefined): 'bull' | 'bear' | 'muted' {
  if (!v || !Number.isFinite(v)) return 'muted';
  return v > 0 ? 'bull' : 'bear';
}
