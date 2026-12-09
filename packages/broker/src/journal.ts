/**
 * Fills ⇄ journal trades.
 *  - fillsToTrades: broker fills → FIFO round trips → journal Trade rows (source 'broker'). This is how a
 *    funded account auto-journals: poll/stream fills, convert, importTrades() dedupes by id.
 *  - tradesToFills: journal trades → entry/exit fills (PaperBroker's in-memory fill history).
 */
import type { Fill, Trade, TradeSymbol } from '@kz/core';
import { POINT_VALUE, round2, toTradeSymbol } from './pnl';
import { ET, zonedParts, ymd, zonedToEpoch } from './time';

const pad = (n: number) => String(n).padStart(2, '0');

function localDateTime(t: number, tz: string): { date: string; time: string } {
  const p = zonedParts(t, tz);
  return { date: ymd(p.y, p.m, p.d), time: `${pad(p.hh)}:${pad(p.mm)}` };
}

interface Lot {
  fill: Fill;
  remaining: number;
}

export interface FillsToTradesOptions {
  /** Zone for the journal's date/time fields (settings.ui.timezone). */
  timezone?: string;
  accountId?: string;
}

/**
 * FIFO-pair fills per symbol into round trips. Partial fills split proportionally; fees are
 * allocated by quantity. Unmatched (open) quantity is returned in `open`.
 */
export function fillsToTrades(fills: Fill[], opts: FillsToTradesOptions = {}): { trades: Trade[]; open: Fill[] } {
  const tz = opts.timezone ?? ET;
  const bySym = new Map<TradeSymbol, Fill[]>();
  for (const f of [...fills].sort((a, b) => a.t - b.t || a.id.localeCompare(b.id))) {
    const arr = bySym.get(f.symbol) ?? [];
    arr.push(f);
    bySym.set(f.symbol, arr);
  }
  const trades: Trade[] = [];
  const open: Fill[] = [];
  for (const [symbol, list] of bySym) {
    const lots: Lot[] = [];
    for (const f of list) {
      let qty = f.qty;
      while (qty > 0 && lots.length && lots[0].fill.side !== f.side) {
        const lot = lots[0];
        const q = Math.min(qty, lot.remaining);
        const entryFee = ((lot.fill.fee ?? 0) * q) / lot.fill.qty;
        const exitFee = ((f.fee ?? 0) * q) / f.qty;
        const a = localDateTime(lot.fill.t, tz);
        const b = localDateTime(f.t, tz);
        trades.push({
          id: `brk:${lot.fill.id}:${f.id}:${q}`,
          accountId: opts.accountId,
          date: a.date,
          time: a.time,
          exitTime: b.time,
          symbol,
          side: lot.fill.side === 'Buy' ? 'Long' : 'Short',
          qty: q,
          entry: lot.fill.price,
          exit: f.price,
          fees: round2(entryFee + exitFee),
          mult: POINT_VALUE[symbol],
          mistakes: [],
          source: 'broker',
          createdAt: f.t,
        });
        lot.remaining -= q;
        qty -= q;
        if (lot.remaining === 0) lots.shift();
      }
      if (qty > 0) lots.push({ fill: { ...f }, remaining: qty });
    }
    for (const l of lots) open.push({ ...l.fill, qty: l.remaining });
  }
  trades.sort((x, y) => (x.createdAt ?? 0) - (y.createdAt ?? 0));
  return { trades, open };
}

/** Journal trades → the entry/exit fills they imply (PaperBroker history). */
export function tradesToFills(trades: Trade[], tz: string = ET): Fill[] {
  const out: Fill[] = [];
  for (const t of trades) {
    const symbol = toTradeSymbol(t.symbol);
    if (!symbol) continue;
    const entryT = t.time ? zonedToEpoch(t.date, t.time, tz) : zonedToEpoch(t.date, '09:30', ET);
    let exitT = t.exitTime ? zonedToEpoch(t.date, t.exitTime, tz) : entryT;
    if (exitT < entryT) exitT += 86_400_000;
    const half = round2((t.fees ?? 0) / 2);
    const open: Fill['side'] = t.side === 'Long' ? 'Buy' : 'Sell';
    const close: Fill['side'] = t.side === 'Long' ? 'Sell' : 'Buy';
    out.push({ id: `${t.id}:in`, symbol, side: open, qty: t.qty, price: t.entry, t: entryT, fee: half });
    out.push({ id: `${t.id}:out`, symbol, side: close, qty: t.qty, price: t.exit, t: exitT, fee: half });
  }
  return out.sort((a, b) => a.t - b.t);
}
