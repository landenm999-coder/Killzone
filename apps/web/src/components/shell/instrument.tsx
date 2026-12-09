'use client';
import { createContext, useCallback, useContext, useMemo, type ReactNode } from 'react';
import type { Root, TradeSymbol } from '@kz/core';
import { useLocalStorage } from '@/hooks/useLocalStorage';

export const SYMBOLS: TradeSymbol[] = ['NQ', 'ES', 'MNQ', 'MES'];
export const ROOT_OF: Record<TradeSymbol, Root> = { NQ: 'NQ', MNQ: 'NQ', ES: 'ES', MES: 'ES' };
export const POINT_VALUE: Record<TradeSymbol, number> = { NQ: 20, MNQ: 2, ES: 50, MES: 5 };

interface Ctx {
  symbol: TradeSymbol;
  root: Root;
  setSymbol: (s: TradeSymbol) => void;
}

const InstrumentCtx = createContext<Ctx>({ symbol: 'NQ', root: 'NQ', setSymbol: () => undefined });

/** Selected instrument shared by the top strip, desk chart and hotkeys (1 = NQ, 2 = ES). */
export function InstrumentProvider({ children }: { children: ReactNode }) {
  const [symbol, set] = useLocalStorage<TradeSymbol>('kz-symbol', 'NQ');
  const setSymbol = useCallback((s: TradeSymbol) => set(s), [set]);
  const v = useMemo(() => ({ symbol, root: ROOT_OF[symbol] ?? 'NQ', setSymbol }), [symbol, setSymbol]);
  return <InstrumentCtx.Provider value={v}>{children}</InstrumentCtx.Provider>;
}

export const useInstrument = () => useContext(InstrumentCtx);
