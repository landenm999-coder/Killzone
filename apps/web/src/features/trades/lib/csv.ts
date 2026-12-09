/**
 * CSV import / export. Compatible with the legacy journal in both directions:
 *  - the journal's own format (header contains `Exit`): Date,Time,Exit Time,Symbol,Side,Qty,Entry,Exit,
 *    Stop,Fees,Multiplier,Setup,Mistakes,Rating,Notes,PnL — ids are the same djb2-xor hash, so files
 *    exported from the old journal dedupe identically here;
 *  - TradingView Paper Trading "History" export: filled orders paired FIFO into round trips per
 *    symbol, partial fills and position flips handled, commission pro-rated by quantity, open
 *    positions skipped.
 * Export appends Setup Id / Account / Source columns; the legacy importer looks columns up by name,
 * so it ignores them and the file still imports there.
 */
import type { Trade } from '@kz/core';
import { calc, withCalc } from './calc';
import { num, pad2 } from './format';
import { cleanSym, symbolRoot } from './instruments';

/** RFC-4180-ish parser (quotes, escaped quotes, CRLF), skipping blank rows. Legacy `parseCSV`. */
export function parseCSV(txt: string): string[][] {
  const rows: string[][] = [];
  let r: string[] = [], f = '', q = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) {
      if (c === '"') {
        if (txt[i + 1] === '"') { f += '"'; i++; } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') { r.push(f); f = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && txt[i + 1] === '\n') i++;
      r.push(f); f = '';
      if (r.some((x) => x.trim())) rows.push(r);
      r = [];
    } else f += c;
  }
  r.push(f);
  if (r.some((x) => x.trim())) rows.push(r);
  return rows;
}

/** Legacy id hash (djb2 with xor, uint32, base36). Must stay bit-identical. */
export function legacyHash(s: string): string {
  let h = 5381;
  for (const c of s) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0;
  return h.toString(36);
}

/** Legacy `toDate`: `YYYY-MM-DD HH:MM[:SS]` kept verbatim; anything else parsed by Date in local time. */
export function toDate(s: string): { date: string; time: string; key: string } | null {
  s = String(s || '').trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/);
  if (m) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}`, key: s };
  const d = new Date(s);
  if (isNaN(+d)) return null;
  const ymd = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const hm = pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  return { date: ymd, time: hm, key: ymd + ' ' + hm + ':' + pad2(d.getSeconds()) };
}

export type ImportFormat = 'journal' | 'tradingview';

export interface ParsedImport {
  format: ImportFormat;
  trades: Trade[];
  /** Positions still open at the end of a TradingView file (skipped). */
  open: number;
  /** Rows that couldn't be read (bad date / numbers). */
  bad: number;
  /** Total fills read (TradingView only). */
  fills?: number;
}

export interface ImportError {
  err: string;
}

const HEADER_JOURNAL = ['Date', 'Time', 'Exit Time', 'Symbol', 'Side', 'Qty', 'Entry', 'Exit', 'Stop', 'Fees', 'Multiplier', 'Setup', 'Mistakes', 'Rating', 'Notes', 'PnL'];
const HEADER_EXTRA = ['Setup Id', 'Account', 'Source'];

/** Parse either supported CSV format. `now` stamps createdAt (pass the app clock). */
export function parseImport(txt: string, now = 0): ParsedImport | ImportError {
  const rows = parseCSV(String(txt).replace(/^﻿/, ''));
  if (rows.length < 2) return { err: 'No rows found.' };
  const H = rows[0].map((h) => h.trim().toLowerCase());
  const ix = (...ns: string[]) => {
    for (const n of ns) {
      const i = H.indexOf(n);
      if (i >= 0) return i;
    }
    return -1;
  };

  if (ix('exit') >= 0) {
    let bad = 0;
    const out: Trade[] = [];
    for (const r of rows.slice(1)) {
      const g = (n: string) => {
        const i = ix(n);
        return i < 0 ? '' : (r[i] ?? '').trim();
      };
      const sym = g('symbol').toUpperCase();
      const t: Trade = {
        id: '',
        date: g('date'),
        time: g('time'),
        exitTime: g('exit time'),
        symbol: sym,
        side: /short/i.test(g('side')) ? 'Short' : 'Long',
        qty: num(g('qty')),
        entry: num(g('entry')),
        exit: num(g('exit')),
        stop: num(g('stop')) || 0,
        fees: num(g('fees')) || 0,
        mult: num(g('multiplier')) || 1,
        setupTag: g('setup'),
        mistakes: g('mistakes').split(';').map((s) => s.trim()).filter(Boolean),
        rating: +g('rating') || 0,
        notes: g('notes'),
        source: (['manual', 'screenshot', 'csv', 'broker', 'setup'].includes(g('source')) ? g('source') : 'csv') as Trade['source'],
        createdAt: now || undefined,
      };
      const setupId = g('setup id');
      if (setupId) t.setupId = setupId;
      const acct = g('account');
      if (acct) t.accountId = acct;
      t.id = 't-' + legacyHash([t.date, t.time, t.symbol, t.qty, t.entry, t.exit].join('|'));
      if (/^\d{4}-\d{2}-\d{2}$/.test(t.date) && !isNaN(t.qty + t.entry + t.exit)) out.push(tidy(t));
      else bad++;
    }
    return { format: 'journal', trades: out, open: 0, bad };
  }

  const iS = ix('symbol'), iSide = ix('side'), iQ = ix('qty', 'quantity', 'filled qty'),
    iP = ix('fill price', 'avg fill price', 'avg. fill price', 'price'),
    iT = ix('closing time', 'fill time', 'time', 'placing time'), iSt = ix('status'), iC = ix('commission', 'fee', 'fees');
  if ([iS, iSide, iQ, iP, iT].includes(-1)) {
    return { err: 'Couldn’t find the Symbol, Side, Qty, Fill Price and Closing Time columns. Turn them on in the History tab’s ⋯ menu and export again.' };
  }
  return { format: 'tradingview', ...pairFills(rows.slice(1), { iS, iSide, iQ, iP, iT, iSt, iC }, now) };
}

interface Fill {
  sym: string;
  mult: number;
  dir: 1 | -1;
  qty: number;
  px: number;
  fee: number;
  date: string;
  time: string;
  key: string;
}

function pairFills(rows: string[][], c: Record<'iS' | 'iSide' | 'iQ' | 'iP' | 'iT' | 'iSt' | 'iC', number>, now: number) {
  let bad = 0;
  const fills: Fill[] = [];
  for (const r of rows) {
    if (c.iSt >= 0 && !/fill/i.test(r[c.iSt] || '')) continue; // cancelled / rejected / working orders
    const d = toDate(r[c.iT]);
    const f = d && {
      ...cleanSym(r[c.iS]),
      dir: (/sell|short/i.test(r[c.iSide]) ? -1 : 1) as 1 | -1,
      qty: Math.abs(num(r[c.iQ])),
      px: num(r[c.iP]),
      fee: c.iC >= 0 ? Math.abs(num(r[c.iC])) || 0 : 0,
      ...d,
    };
    if (f && f.qty > 0 && !isNaN(f.px)) fills.push(f);
    else bad++;
  }
  // Stable sort by timestamp string (same as legacy).
  fills.sort((a, b) => a.key.localeCompare(b.key));

  interface Pos { q: number; dir: 1 | -1; eq: number; ev: number; xq: number; xv: number; fee: number; st: Fill; mult: number }
  const pos: Record<string, Pos> = {};
  const out: Trade[] = [];
  for (const f of fills) {
    let left = f.qty;
    while (left > 1e-9) {
      let p = pos[f.sym];
      if (!p || p.q === 0) p = pos[f.sym] = { q: 0, dir: f.dir, eq: 0, ev: 0, xq: 0, xv: 0, fee: 0, st: f, mult: f.mult };
      if (p.dir === f.dir) {
        p.q += left; p.eq += left; p.ev += left * f.px; p.fee += (f.fee * left) / f.qty; left = 0;
      } else {
        const cq = Math.min(left, p.q);
        p.q -= cq; p.xq += cq; p.xv += cq * f.px; p.fee += (f.fee * cq) / f.qty; left -= cq;
        if (p.q < 1e-9) {
          p.q = 0;
          const t: Trade = {
            id: '',
            date: p.st.date,
            time: p.st.time,
            exitTime: f.date === p.st.date ? f.time : '',
            symbol: f.sym,
            side: p.dir > 0 ? 'Long' : 'Short',
            qty: +p.eq.toFixed(6),
            entry: +(p.ev / p.eq).toFixed(6),
            exit: +(p.xv / p.xq).toFixed(6),
            stop: 0,
            fees: +p.fee.toFixed(2),
            mult: p.mult,
            setupTag: '',
            mistakes: [],
            rating: 0,
            notes: '',
            source: 'csv',
            createdAt: now || undefined,
          };
          t.id = 't-' + legacyHash(['tv', f.sym, p.st.key, f.key, t.qty, t.entry, t.exit].join('|'));
          out.push(tidy(t));
        }
      }
    }
  }
  return { trades: out, open: Object.values(pos).filter((p) => p.q > 0).length, bad, fills: fills.length };
}

/** Drop empty optional fields so stored records stay small. */
function tidy(t: Trade): Trade {
  const o: Trade = { ...t };
  if (!o.time) delete o.time;
  if (!o.exitTime) delete o.exitTime;
  if (!o.stop) delete o.stop;
  if (!o.setupTag) delete o.setupTag;
  if (!o.rating) delete o.rating;
  if (!o.notes) delete o.notes;
  if (o.createdAt == null) delete o.createdAt;
  return o;
}

/** Content signature used to catch the same trade imported under a different id. */
export function tradeSignature(t: Pick<Trade, 'date' | 'time' | 'symbol' | 'side' | 'qty' | 'entry' | 'exit'>): string {
  return [t.date, t.time || '', symbolRoot(t.symbol), t.side, +t.qty, +(+t.entry).toFixed(4), +(+t.exit).toFixed(4)].join('|');
}

export interface ImportPlan {
  add: Trade[];
  /** Same id already stored. */
  existing: Trade[];
  /** Different id, but identical date/time/symbol/side/qty/prices to a stored trade. */
  lookalike: Trade[];
  /** Repeated inside the file itself. */
  dupInFile: Trade[];
}

/** Split parsed trades into what will be added vs skipped against what's already stored. */
export function planImport(incoming: Trade[], stored: Trade[]): ImportPlan {
  const ids = new Set(stored.map((t) => t.id));
  const sigs = new Set(stored.map(tradeSignature));
  const seen = new Set<string>();
  const plan: ImportPlan = { add: [], existing: [], lookalike: [], dupInFile: [] };
  for (const t of incoming) {
    if (seen.has(t.id)) { plan.dupInFile.push(t); continue; }
    seen.add(t.id);
    if (ids.has(t.id)) plan.existing.push(t);
    else if (sigs.has(tradeSignature(t))) plan.lookalike.push(t);
    else plan.add.push(t);
  }
  return plan;
}

const q = (v: unknown) => {
  const s = String(v ?? '');
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

/** Journal CSV export (legacy columns + trailing Setup Id / Account / Source). Chronological. */
export function exportCSV(trades: Trade[], opts: { legacyOnly?: boolean } = {}): string {
  const head = opts.legacyOnly ? HEADER_JOURNAL : HEADER_JOURNAL.concat(HEADER_EXTRA);
  const lines = withCalc(trades).map((t) => {
    const base = [t.date, t.time, t.exitTime, t.symbol, t.side, t.qty, t.entry, t.exit, t.stop || '', t.fees || 0, t.mult || 1, t.setupTag, (t.mistakes || []).join('; '), t.rating || '', t.notes, calc(t).pnl.toFixed(2)];
    const row = opts.legacyOnly ? base : base.concat([t.setupId, t.accountId, t.source]);
    return row.map(q).join(',');
  });
  return [head.join(',')].concat(lines).join('\n');
}
