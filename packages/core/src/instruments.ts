import type { FeedSymbol, InstrumentSpec, ProxySymbol, Root, TradeSymbol } from './types';

/**
 * CME equity-index futures we trade. Micros share price (and tick) with their parent;
 * only the dollar value per point differs.
 */
export const INSTRUMENTS: Record<TradeSymbol, InstrumentSpec> = {
  NQ: { symbol: 'NQ', root: 'NQ', tick: 0.25, pointValue: 20, proxy: 'QQQ', feed: 'NQ=F', name: 'E-mini Nasdaq-100' },
  MNQ: { symbol: 'MNQ', root: 'NQ', tick: 0.25, pointValue: 2, proxy: 'QQQ', feed: 'NQ=F', name: 'Micro E-mini Nasdaq-100' },
  ES: { symbol: 'ES', root: 'ES', tick: 0.25, pointValue: 50, proxy: 'SPY', feed: 'ES=F', name: 'E-mini S&P 500' },
  MES: { symbol: 'MES', root: 'ES', tick: 0.25, pointValue: 5, proxy: 'SPY', feed: 'ES=F', name: 'Micro E-mini S&P 500' },
};

export const ROOTS: readonly Root[] = ['NQ', 'ES'];

/** The full-size contract for each root. */
export const ROOT_SPEC: Record<Root, InstrumentSpec> = { NQ: INSTRUMENTS.NQ, ES: INSTRUMENTS.ES };

/** Free real-time proxy per root (QQQ tracks NQ, SPY tracks ES). */
export const PROXY_OF: Record<Root, ProxySymbol> = { NQ: 'QQQ', ES: 'SPY' };

/** Yahoo continuous-contract feed per root. */
export const FEED_OF: Record<Root, 'NQ=F' | 'ES=F'> = { NQ: 'NQ=F', ES: 'ES=F' };

/** Reverse lookup: any feed or trade symbol to its root (null for unknown). */
export function rootOf(symbol: TradeSymbol | FeedSymbol | string): Root | null {
  switch (symbol) {
    case 'NQ': case 'MNQ': case 'NQ=F': case 'QQQ': return 'NQ';
    case 'ES': case 'MES': case 'ES=F': case 'SPY': return 'ES';
    default: return null;
  }
}

/** Tick size of a root (both roots are 0.25 today, but never hard-code it). */
export function tickOf(root: Root): number {
  return ROOT_SPEC[root].tick;
}

/** The other root, used for SMT divergence (NQ vs ES). */
export function otherRoot(root: Root): Root {
  return root === 'NQ' ? 'ES' : 'NQ';
}
