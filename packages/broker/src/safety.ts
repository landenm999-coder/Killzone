/**
 * Order-entry safety model (SPEC §1 rule 3: alerts, not auto-trading).
 *
 * An order reaches a broker only if ALL of these hold:
 *  1. the adapter was constructed with network enabled (off by default),
 *  2. settings.ui.orderEntry is on (off by default, toggled by the user),
 *  3. the request carries `userConfirmed: true` — set only by the confirm dialog's tap handler,
 *  4. the pre-trade risk check passes (unless the caller explicitly has no risk context).
 * Nothing in this package schedules, retries or originates an order.
 */
import type { OrderRequest } from '@kz/core';

export class BrokerError extends Error {
  constructor(
    public code:
      | 'NETWORK_DISABLED'
      | 'ORDER_ENTRY_DISABLED'
      | 'NOT_CONFIRMED'
      | 'RISK_BLOCKED'
      | 'NOT_CONNECTED'
      | 'NOT_IMPLEMENTED'
      | 'BAD_REQUEST'
      | 'AUTH_FAILED'
      | 'API_ERROR',
    message: string,
  ) {
    super(message);
    this.name = 'BrokerError';
  }
}

export interface OrderGateContext {
  /** Live read of settings.ui.orderEntry. A function so a toggle takes effect without rebuilding the adapter. */
  orderEntryEnabled: () => boolean;
  /** Optional pre-trade check (see risk.preTradeCheck). Returns reasons to block; empty = allowed. */
  preTradeCheck?: (order: OrderRequest) => string[];
}

export function assertOrderAllowed(order: OrderRequest, ctx: OrderGateContext): void {
  if (!ctx.orderEntryEnabled()) {
    throw new BrokerError('ORDER_ENTRY_DISABLED', 'Order entry is off. Turn it on in Account → Broker before sending orders.');
  }
  // Runtime check: the type says `true`, but JS callers or casts could bypass it.
  if ((order as { userConfirmed?: unknown }).userConfirmed !== true) {
    throw new BrokerError('NOT_CONFIRMED', 'Order was not confirmed by the user. Orders are only sent from the confirm dialog.');
  }
  if (!Number.isFinite(order.qty) || order.qty <= 0 || !Number.isInteger(order.qty)) {
    throw new BrokerError('BAD_REQUEST', 'Quantity must be a positive whole number.');
  }
  if ((order.type === 'limit' || order.type === 'stop') && !(typeof order.price === 'number' && Number.isFinite(order.price))) {
    throw new BrokerError('BAD_REQUEST', `A ${order.type} order needs a price.`);
  }
  if (order.bracket) {
    const { stop, target } = order.bracket;
    const ok = order.side === 'Buy' ? stop < target : stop > target;
    if (!ok) throw new BrokerError('BAD_REQUEST', 'Bracket stop and target are on the wrong sides.');
  }
  const reasons = ctx.preTradeCheck?.(order) ?? [];
  if (reasons.length) throw new BrokerError('RISK_BLOCKED', reasons.join(' '));
}
