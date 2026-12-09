import { describe, expect, it } from 'vitest';
import type { Trade } from '@kz/core';
import { exportCSV, legacyHash, parseCSV, parseImport, planImport, type ParsedImport } from './csv';
import { calc } from './calc';

/* ── Reference: the legacy journal's import code, verbatim (minus DOM), to prove parity. ── */
/* eslint-disable */
const L = (() => {
  const pad = (n: any) => String(n).padStart(2, '0');
  const ymd = (d: Date) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const num = (v: any) => (v === '' || v == null ? NaN : +String(v).replace(/[,$\s]/g, ''));
  const MULT: any = { ES: 50, MES: 5, NQ: 20, MNQ: 2, YM: 5, MYM: 0.5, RTY: 50, M2K: 5, CL: 1000, MCL: 100, GC: 100, MGC: 10 };
  const cleanSym = (s: any) => { s = String(s || '').toUpperCase().replace(/^.*:/, '').trim(); const m = s.match(/^([A-Z0-9]{1,4}?)(?:[FGHJKMNQUVXZ]\d{1,4}|\d!)$/); return { sym: s, mult: MULT[m ? m[1] : s] || 1 }; };
  function parseCSV(txt: string) { const rows: any[] = []; let r: any[] = [], f = '', q = false; for (let i = 0; i < txt.length; i++) { const c = txt[i]; if (q) { if (c === '"') { if (txt[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; } else if (c === '"') q = true; else if (c === ',') { r.push(f); f = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && txt[i + 1] === '\n') i++; r.push(f); f = ''; if (r.some((x) => x.trim())) rows.push(r); r = []; } else f += c; } r.push(f); if (r.some((x) => x.trim())) rows.push(r); return rows; }
  function hash(s: string) { let h = 5381; for (const c of s) h = (h * 33 ^ c.charCodeAt(0)) >>> 0; return h.toString(36); }
  function toDate(s: any) { s = String(s || '').trim(); const m = s.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/); if (m) return { date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}`, key: s }; const d = new Date(s); if (isNaN(+d)) return null; return { date: ymd(d), time: pad(d.getHours()) + ':' + pad(d.getMinutes()), key: ymd(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()) }; }
  function importRows(txt: string): any {
    const rows = parseCSV(txt.replace(/^﻿/, '')); if (rows.length < 2) return { err: 'No rows found.' };
    const H = rows[0].map((h: string) => h.trim().toLowerCase()), ix = (...ns: string[]) => { for (const n of ns) { const i = H.indexOf(n); if (i >= 0) return i; } return -1; };
    if (ix('exit') >= 0) { const out = rows.slice(1).map((r: any) => { const g = (n: string) => { const i = ix(n); return i < 0 ? '' : (r[i] ?? '').trim(); }; const t: any = { date: g('date'), time: g('time'), exitTime: g('exit time'), symbol: g('symbol').toUpperCase(), side: /short/i.test(g('side')) ? 'Short' : 'Long', qty: num(g('qty')), entry: num(g('entry')), exit: num(g('exit')), stop: num(g('stop')) || 0, fees: num(g('fees')) || 0, mult: num(g('multiplier')) || 1, setup: g('setup'), mistakes: g('mistakes').split(';').map((s: string) => s.trim()).filter(Boolean), rating: +g('rating') || 0, notes: g('notes') }; t.id = 't-' + hash([t.date, t.time, t.symbol, t.qty, t.entry, t.exit].join('|')); return t; }).filter((t: any) => /^\d{4}-\d{2}-\d{2}$/.test(t.date) && !isNaN(t.qty + t.entry + t.exit)); return { trades: out, open: 0 }; }
    const iS = ix('symbol'), iSide = ix('side'), iQ = ix('qty', 'quantity', 'filled qty'), iP = ix('fill price', 'avg fill price', 'avg. fill price', 'price'), iT = ix('closing time', 'fill time', 'time', 'placing time'), iSt = ix('status'), iC = ix('commission', 'fee', 'fees');
    if ([iS, iSide, iQ, iP, iT].includes(-1)) return { err: 'cols' };
    const fills: any[] = rows.slice(1).filter((r: any) => iSt < 0 || /fill/i.test(r[iSt] || '')).map((r: any) => { const d = toDate(r[iT]); return d && { ...cleanSym(r[iS]), dir: /sell|short/i.test(r[iSide]) ? -1 : 1, qty: Math.abs(num(r[iQ])), px: num(r[iP]), fee: iC >= 0 ? Math.abs(num(r[iC])) || 0 : 0, ...d }; }).filter((f: any) => f && f.qty > 0 && !isNaN(f.px)).sort((a: any, b: any) => a.key.localeCompare(b.key));
    const pos: any = {}, out: any[] = [];
    for (const f of fills) { let left = f.qty; while (left > 1e-9) { let p = pos[f.sym]; if (!p || p.q === 0) { p = pos[f.sym] = { q: 0, dir: f.dir, eq: 0, ev: 0, xq: 0, xv: 0, fee: 0, st: f, mult: f.mult }; } if (p.dir === f.dir) { p.q += left; p.eq += left; p.ev += left * f.px; p.fee += f.fee * left / f.qty; left = 0; } else { const c = Math.min(left, p.q); p.q -= c; p.xq += c; p.xv += c * f.px; p.fee += f.fee * c / f.qty; left -= c; if (p.q < 1e-9) { p.q = 0; const t: any = { date: p.st.date, time: p.st.time, exitTime: f.date === p.st.date ? f.time : '', symbol: f.sym, side: p.dir > 0 ? 'Long' : 'Short', qty: +p.eq.toFixed(6), entry: +(p.ev / p.eq).toFixed(6), exit: +(p.xv / p.xq).toFixed(6), stop: 0, fees: +p.fee.toFixed(2), mult: p.mult }; t.id = 't-' + hash(['tv', f.sym, p.st.key, f.key, t.qty, t.entry, t.exit].join('|')); out.push(t); } } } }
    return { trades: out, open: Object.values(pos).filter((p: any) => p.q > 0).length };
  }
  return { importRows, hash };
})();
/* eslint-enable */

const TV = `Symbol,Side,Type,Qty,Price,Fill Price,Status,Commission,Closing Time,Order ID
CME_MINI:MNQZ2026,Buy,Market,2,,21450.25,Filled,1.48,2026-12-01 09:41:12,1
CME_MINI:MNQZ2026,Sell,Limit,1,21490,21490.00,Filled,0.74,2026-12-01 09:58:03,2
CME_MINI:MNQZ2026,Sell,Limit,1,21500,21500.50,Filled,0.74,2026-12-01 10:04:40,3
CME_MINI:ESZ2026,Sell,Market,1,,5990.25,Filled,2.84,2026-12-01 10:15:00,4
CME_MINI:ESZ2026,Buy,Market,3,,5985.00,Filled,8.52,2026-12-01 10:31:30,5
CME_MINI:ESZ2026,Sell,Market,2,,5992.75,Filled,5.68,2026-12-01 10:50:00,6
CME_MINI:NQ1!,Buy,Limit,1,21400,,Cancelled,,2026-12-01 11:00:00,7
CME_MINI:NQ1!,Sell,Market,1,,21420.5,Filled,2.84,2026-12-02 09:35:00,8
NASDAQ:AAPL,Buy,Market,10,,231.5,Filled,0,2026-12-02 09:45:00,9
`;

describe('TradingView import', () => {
  const r = parseImport(TV) as ParsedImport;
  it('pairs fills FIFO with partials and flips', () => {
    expect(r.format).toBe('tradingview');
    // MNQ: 2 long @21450.25 → closed by 2 partial sells (avg 21495.25). ES: short 1 → buy 3 flips to long 2 → sell 2 closes.
    expect(r.trades.map((t) => [t.symbol, t.side, t.qty, t.entry, t.exit, t.fees])).toEqual([
      ['MNQZ2026', 'Long', 2, 21450.25, 21495.25, 2.96],
      ['ESZ2026', 'Short', 1, 5990.25, 5985, 5.68],
      ['ESZ2026', 'Long', 2, 5985, 5992.75, 11.36],
    ]);
    expect(r.trades[0]).toMatchObject({ date: '2026-12-01', time: '09:41', exitTime: '10:04', mult: 2, source: 'csv' });
    expect(r.trades[2].mult).toBe(50);
  });
  it('skips cancelled orders and counts open positions', () => {
    expect(r.open).toBe(2); // NQ short opened 12-02, AAPL long
  });
  it('P&L of the flipped trade includes pro-rated fees', () => {
    expect(calc(r.trades[1]).pnl).toBeCloseTo(5.25 * 50 - 5.68);
  });
  it('is identical to the legacy importer (ids, prices, fees)', () => {
    const legacy = L.importRows(TV);
    expect(legacy.open).toBe(r.open);
    expect(r.trades.map((t) => ({ id: t.id, date: t.date, time: t.time, exitTime: t.exitTime || '', symbol: t.symbol, side: t.side, qty: t.qty, entry: t.entry, exit: t.exit, fees: t.fees, mult: t.mult })))
      .toEqual(legacy.trades.map((t: any) => ({ id: t.id, date: t.date, time: t.time, exitTime: t.exitTime, symbol: t.symbol, side: t.side, qty: t.qty, entry: t.entry, exit: t.exit, fees: t.fees, mult: t.mult })));
  });
  it('re-importing the same file adds nothing', () => {
    const again = parseImport(TV) as ParsedImport;
    const plan = planImport(again.trades, r.trades);
    expect(plan.add).toHaveLength(0);
    expect(plan.existing).toHaveLength(3);
  });
  it('reports missing columns', () => {
    expect(parseImport('Symbol,Side\nNQ,Buy')).toHaveProperty('err');
    expect(parseImport('')).toEqual({ err: 'No rows found.' });
  });
  it('handles BOM and CRLF', () => {
    const x = parseImport('﻿' + TV.replace(/\n/g, '\r\n')) as ParsedImport;
    expect(x.trades).toHaveLength(3);
  });
});

describe('journal CSV round trip', () => {
  const trades: Trade[] = [
    { id: 'a', date: '2026-11-20', time: '09:41', exitTime: '10:05', symbol: 'MNQZ2026', side: 'Long', qty: 2, entry: 21450, exit: 21492, stop: 21430, fees: 4.2, mult: 2, setupTag: 'Asia sweep + MSS', mistakes: ['Chased', 'Early exit'], rating: 4, notes: 'Line one, with "quotes"\nline two', source: 'manual', setupId: 'NQ-abc', accountId: 'acc1' },
    { id: 'b', date: '2026-11-21', symbol: 'ES', side: 'Short', qty: 1, entry: 5990.25, exit: 5995, mult: 50, mistakes: [], source: 'csv' },
  ];
  it('export has the legacy columns first and PnL computed', () => {
    const csv = exportCSV(trades);
    const rows = parseCSV(csv);
    expect(rows[0].slice(0, 16).join(',')).toBe('Date,Time,Exit Time,Symbol,Side,Qty,Entry,Exit,Stop,Fees,Multiplier,Setup,Mistakes,Rating,Notes,PnL');
    expect(rows[1][15]).toBe('163.80');
    expect(rows[2][15]).toBe('-237.50');
    expect(rows[1][12]).toBe('Chased; Early exit');
    expect(rows[1][14]).toBe('Line one, with "quotes"\nline two');
  });
  it('import of our export restores every field', () => {
    const back = parseImport(exportCSV(trades)) as ParsedImport;
    expect(back.format).toBe('journal');
    const [a, b] = back.trades;
    expect(a).toMatchObject({ date: '2026-11-20', time: '09:41', exitTime: '10:05', symbol: 'MNQZ2026', side: 'Long', qty: 2, entry: 21450, exit: 21492, stop: 21430, fees: 4.2, mult: 2, setupTag: 'Asia sweep + MSS', mistakes: ['Chased', 'Early exit'], rating: 4, setupId: 'NQ-abc', accountId: 'acc1', source: 'manual' });
    expect(b).toMatchObject({ symbol: 'ES', side: 'Short', entry: 5990.25, exit: 5995, mult: 50, source: 'csv' });
  });
  it('ids match the legacy importer for both our export and a legacy export', () => {
    const ours = exportCSV(trades);
    const legacyFile = exportCSV(trades, { legacyOnly: true });
    expect(parseCSV(legacyFile)[0]).toHaveLength(16);
    const mine = (parseImport(ours) as ParsedImport).trades.map((t) => t.id);
    expect(L.importRows(ours).trades.map((t: any) => t.id)).toEqual(mine);
    expect(L.importRows(legacyFile).trades.map((t: any) => t.id)).toEqual(mine);
  });
  it('legacy hash is bit-identical, including non-ASCII', () => {
    for (const s of ['', 'abc', '2026-11-20|09:41|MNQZ2026|2|21450|21492', 'tv|NQ|ü−€😀']) expect(legacyHash(s)).toBe(L.hash(s));
  });
  it('skips rows with bad dates or numbers', () => {
    const x = parseImport('Date,Symbol,Side,Qty,Entry,Exit\n2026-11-01,NQ,Long,1,100,101\n11/02/2026,NQ,Long,1,100,101\n2026-11-03,NQ,Long,x,100,101') as ParsedImport;
    expect(x.trades).toHaveLength(1);
    expect(x.bad).toBe(2);
  });
  it('flags look-alike trades already stored under another id', () => {
    const imported = (parseImport(exportCSV(trades)) as ParsedImport).trades;
    const plan = planImport(imported, trades);
    expect(plan.lookalike).toHaveLength(2);
    expect(plan.add).toHaveLength(0);
    const dup = planImport([imported[0], imported[0]], []);
    expect(dup.add).toHaveLength(1);
    expect(dup.dupInFile).toHaveLength(1);
  });
});
