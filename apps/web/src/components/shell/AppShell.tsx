'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import type { Trade } from '@kz/core';
import { Dialog, Kbd, Toaster } from '@/components/ui';
import { useHotkeys } from '@/hooks/useHotkeys';
import { TradeFormDialog } from '@/features/trades';
import { AlertBanner } from './AlertBanner';
import { InstrumentProvider, useInstrument } from './instrument';
import { MobileTabBar } from './MobileNav';
import { NAV } from './nav';
import { Rail } from './Rail';
import { refreshTrades, startRuntime } from './runtime';
import { TopStrip } from './TopStrip';

interface ShellActions {
  /** Open the trade form, optionally prefilled (e.g. from a setup). */
  openLogTrade: (initial?: Partial<Trade>) => void;
  openShortcuts: () => void;
}

const ShellCtx = createContext<ShellActions>({ openLogTrade: () => undefined, openShortcuts: () => undefined });
export const useShell = () => useContext(ShellCtx);

const SHORTCUTS: [string[], string][] = [
  [['N'], 'Log trade'],
  [['1'], 'NQ on chart'],
  [['2'], 'ES on chart'],
  [['/'], 'Search on this page'],
  ...NAV.map((n) => [['G', n.key.toUpperCase()], `Go to ${n.label}`] as [string[], string]),
  [['?'], 'This list'],
];

function Hotkeys({ onLog, onHelp }: { onLog: () => void; onHelp: () => void }) {
  const router = useRouter();
  const { setSymbol } = useInstrument();
  const map: Record<string, () => void> = {
    n: onLog,
    '1': () => setSymbol('NQ'),
    '2': () => setSymbol('ES'),
    '?': onHelp,
    '/': () => {
      const el = document.querySelector<HTMLElement>('[data-search]');
      el?.focus();
    },
  };
  for (const n of NAV) map[`g ${n.key}`] = () => router.push(n.href);
  useHotkeys(map);
  return null;
}

function Inner({ children }: { children: ReactNode }) {
  const [log, setLog] = useState<{ open: boolean; initial?: Partial<Trade> }>({ open: false });
  const [help, setHelp] = useState(false);

  useEffect(() => startRuntime(), []);

  const openLogTrade = useCallback((initial?: Partial<Trade>) => setLog({ open: true, initial }), []);
  const openShortcuts = useCallback(() => setHelp(true), []);
  const actions = useMemo(() => ({ openLogTrade, openShortcuts }), [openLogTrade, openShortcuts]);

  return (
    <ShellCtx.Provider value={actions}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-[100] focus:rounded-ctl focus:bg-raised focus:px-3 focus:py-1.5"
      >
        Skip to content
      </a>
      <Rail onShortcuts={openShortcuts} />
      <div className="flex min-h-dvh flex-col md:pl-16">
        <TopStrip />
        <main id="main" className="flex min-h-0 flex-1 flex-col pb-[calc(56px+env(safe-area-inset-bottom))] md:pb-0">
          {children}
        </main>
      </div>
      <MobileTabBar onLogTrade={() => openLogTrade()} />
      <AlertBanner />
      <Toaster />
      <Hotkeys onLog={() => openLogTrade()} onHelp={openShortcuts} />
      <TradeFormDialog
        open={log.open}
        initial={log.initial}
        onClose={() => setLog({ open: false })}
        onSaved={() => {
          void refreshTrades();
          window.dispatchEvent(new Event('kz:data-changed'));
        }}
      />
      <Dialog open={help} onClose={() => setHelp(false)} title="Keyboard shortcuts" size="sm">
        <dl className="grid grid-cols-[1fr_auto] gap-y-2 text-13">
          {SHORTCUTS.map(([keys, label]) => (
            <div key={label} className="contents">
              <dt className="text-muted">{label}</dt>
              <dd className="flex justify-end gap-1">
                {keys.map((k, i) => (
                  <span key={k} className="flex items-center gap-1">
                    {i > 0 ? <span className="text-11 text-faint">then</span> : null}
                    <Kbd>{k}</Kbd>
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
      </Dialog>
    </ShellCtx.Provider>
  );
}

/** The app frame: rail (desktop), top strip, tab bar (phone), banner, toasts, hotkeys, log-trade dialog. */
export function AppShell({ children }: { children: ReactNode }) {
  return (
    <InstrumentProvider>
      <Inner>{children}</Inner>
    </InstrumentProvider>
  );
}
