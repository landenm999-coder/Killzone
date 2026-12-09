/**
 * PaperBroker — in-memory broker backed by the journal.
 *
 * History: every journal trade for the account becomes an entry + exit fill, so balance =
 * start + net P&L of the journal. Orders: optional simulated fills at a caller-supplied mark
 * price, behind the same safety gate as a live broker (order entry on + userConfirmed + risk).
 * No network, no timers, nothing fires on its own.
 */
import type { BrokerAdapter, Fill, OrderRequest, Position, Trade, TradeSymbol } from '@kz/core';
import { fillsToTrades, tradesToFills } from './journal';
import { POINT_VALUE, round2, tradePnl } from './pnl';
import { assertOrderAllowed, BrokerError, type OrderGateContext } from './safety';

export interface PaperAccountInput {
  id: string;
  name: string;
  startBalance: number;
  trades: Trade[];
}

export interface PaperBrokerOptions extends Partial<OrderGateContext> {
  accounts: PaperAccountInput[];
  /** Mark price for simulated market fills. Without it, market orders are rejected. */
  markPrice?: (symbol: TradeSymbol) => number | undefined;
  /** Clock for simulated fills. Inject the market clock (lib/live now()) — never Date.now() in tests. */
  now?: () => number;
  /** Zone the journal's times are written in. */
  timezone?: string;
  /** Simulated commission per contract per side. */
  feePerSide?: number;
}

interface PaperState {
  input: PaperAccountInput;
  fills: Fill[];
  seq: number;
}

export class PaperBroker implements BrokerAdapter {
  readonly id = 'paper' as const;
  readonly label = 'Paper';
  private state = new Map<string, PaperState>();
  private connected = false;

  constructor(private opts: PaperBrokerOptions) {
    this.load(opts.accounts);
  }

  /** Replace the journal-backed history (call after trades change). */
  load(accounts: PaperAccountInput[]) {
    this.state.clear();
    for (const a of accounts) {
      this.state.set(a.id, { input: a, fills: tradesToFills(a.trades, this.opts.timezone), seq: 0 });
    }
  }

  async connect() {
    this.connected = true;
  }
  async disconnect() {
    this.connected = false;
  }
  get isConnected() {
    return this.connected;
  }

  private acct(id: string): PaperState {
    const s = this.state.get(id);
    if (!s) throw new BrokerError('BAD_REQUEST', `Unknown paper account ${id}`);
    return s;
  }

  async getAccounts() {
    return [...this.state.values()].map((s) => ({ id: s.input.id, name: s.input.name, balance: this.balance(s.input.id) }));
  }

  /** Realized balance: start + journal P&L + simulated round trips. */
  balance(accountId: string): number {
    const s = this.acct(accountId);
    const journal = s.input.trades.reduce((sum, t) => sum + tradePnl(t), 0);
    const simFills = s.fills.filter((f) => f.id.startsWith('sim:'));
    const sim = fillsToTrades(simFills).trades.reduce((sum, t) => sum + tradePnl(t), 0);
    return round2(s.input.startBalance + journal + sim);
  }

  async getPositions(accountId: string): Promise<Position[]> {
    const { open } = fillsToTrades(this.acct(accountId).fills);
    const bySym = new Map<TradeSymbol, { qty: number; cost: number; side: 'Long' | 'Short' }>();
    for (const f of open) {
      const p = bySym.get(f.symbol) ?? { qty: 0, cost: 0, side: f.side === 'Buy' ? 'Long' : 'Short' };
      p.qty += f.qty;
      p.cost += f.qty * f.price;
      bySym.set(f.symbol, p);
    }
    return [...bySym].map(([symbol, p]) => ({ symbol, qty: p.qty, side: p.side, avgPrice: round2(p.cost / p.qty) }));
  }

  /** Open P&L for live risk (needs mark prices). */
  async unrealizedPnl(accountId: string): Promise<number> {
    let sum = 0;
    for (const p of await this.getPositions(accountId)) {
      const mark = this.opts.markPrice?.(p.symbol);
      if (mark === undefined) continue;
      sum += (mark - p.avgPrice) * (p.side === 'Long' ? 1 : -1) * p.qty * POINT_VALUE[p.symbol];
    }
    return round2(sum);
  }

  async getFills(accountId: string, since: number): Promise<Fill[]> {
    return this.acct(accountId).fills.filter((f) => f.t >= since);
  }

  /**
   * Simulated order. Market orders fill immediately at the mark; limit/stop orders are not
   * simulated (paper trading through the journal is the primary flow) and are rejected.
   */
  async placeOrder(accountId: string, order: OrderRequest): Promise<{ orderId: string }> {
    assertOrderAllowed(order, {
      orderEntryEnabled: this.opts.orderEntryEnabled ?? (() => false),
      preTradeCheck: this.opts.preTradeCheck,
    });
    if (order.type !== 'market') throw new BrokerError('NOT_IMPLEMENTED', 'Paper broker only simulates market orders.');
    const mark = this.opts.markPrice?.(order.symbol);
    if (mark === undefined) throw new BrokerError('BAD_REQUEST', `No mark price for ${order.symbol}.`);
    const s = this.acct(accountId);
    const t = this.opts.now ? this.opts.now() : 0;
    const id = `sim:${accountId}:${++s.seq}`;
    s.fills.push({ id, symbol: order.symbol, side: order.side, qty: order.qty, price: mark, t, fee: (this.opts.feePerSide ?? 0) * order.qty });
    return { orderId: id };
  }
}
