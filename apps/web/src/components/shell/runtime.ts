'use client';
/**
 * Shell runtime: one shared subscription per feed for the whole app (quotes,
 * engine snapshot, alerts, today's P&L). Components read slices with the hooks
 * below (useSyncExternalStore), so a price tick only re-renders what shows it.
 */
import { useSyncExternalStore } from 'react';
import type { Account, Alert, DataQuality, EngineSnapshot, QualifiedBar, Root, SessionWindow, Trade, UserSettings } from '@kz/core';
import * as api from '@/lib/api';
import * as live from '@/lib/live';
import { tradingDate } from '@/features/desk/sessions';
import { defaultEngineConfig } from '@/lib/engine-bridge';

type L = () => void;

function store<T>(initial: T) {
  let v = initial;
  const ls = new Set<L>();
  return {
    get: () => v,
    set(next: T) {
      if (Object.is(next, v)) return;
      v = next;
      ls.forEach((l) => l());
    },
    sub(l: L) {
      ls.add(l);
      return () => ls.delete(l);
    },
  };
}

export interface Quote {
  last: QualifiedBar | null;
  /** Close of the prior trading date (17:00 ET), for the change figure. */
  prevClose: number | null;
  quality: DataQuality;
  /** Bars loaded (history received). */
  ready: boolean;
}

const emptyQuote: Quote = { last: null, prevClose: null, quality: 'replay', ready: false };

export const quotes = {
  NQ: store<Quote>(emptyQuote),
  ES: store<Quote>(emptyQuote),
};
export const snapshot = store<EngineSnapshot | null>(null);
export const alerts = store<Alert[]>([]);
export const settings = store<UserSettings | null>(null);
export const accounts = store<Account[]>([]);
export const trades = store<Trade[] | null>(null);
export const latestAlert = store<Alert | null>(null);
export const errors = store<{ feed?: string; alerts?: string }>({});

let started = false;
let refCount = 0;
const stops: (() => void)[] = [];

function prevCloseFor(bars: QualifiedBar[], last: QualifiedBar): number | null {
  const td = tradingDate(last.t);
  for (let i = bars.length - 1; i >= 0; i--) {
    if (tradingDate(bars[i].t) !== td) return bars[i].c;
  }
  return null;
}

export async function refreshTrades() {
  try {
    trades.set(await api.listTrades());
  } catch {
    /* keep previous */
  }
}

export async function refreshAccountData() {
  try {
    const [s, a] = await Promise.all([api.getSettings(), api.listAccounts()]);
    settings.set(s);
    accounts.set(a);
  } catch {
    /* ignore — shell shows dashes */
  }
}

/** Start shared feeds. Idempotent; returns a release function. */
export function startRuntime(): () => void {
  refCount++;
  if (!started) {
    started = true;
    for (const root of ['NQ', 'ES'] as Root[]) {
      let prevClose: number | null = null;
      let prevTd = '';
      stops.push(
        live.subscribeLiveBars(root, (u) => {
          const td = tradingDate(u.last.t);
          if (td !== prevTd || prevClose === null) {
            prevClose = prevCloseFor(u.bars, u.last);
            prevTd = td;
          }
          quotes[root].set({ last: u.last, prevClose, quality: u.quality, ready: true });
        }),
      );
    }
    stops.push(live.subscribeSnapshot((s) => snapshot.set(s)));
    api
      .listAlerts(100)
      .then((list) => {
        const seen = new Set(alerts.get().map((a) => a.id));
        alerts.set([...alerts.get(), ...list.filter((a) => !seen.has(a.id))].sort((a, b) => b.t - a.t));
      })
      .catch((e) => errors.set({ ...errors.get(), alerts: String(e?.message ?? e) }));
    stops.push(
      api.subscribeAlerts((a) => {
        const cur = alerts.get();
        if (cur.some((x) => x.id === a.id)) return;
        alerts.set([a, ...cur].slice(0, 300));
        latestAlert.set(a);
        // New outcomes / triggers change today's numbers soon after; refresh lazily.
      }),
    );
    void refreshAccountData();
    void refreshTrades();
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void refreshTrades();
        void refreshAccountData();
      }
    };
    const onChanged = () => {
      void refreshTrades();
      void refreshAccountData();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('kz:data-changed', onChanged);
    const poll = setInterval(() => void refreshTrades(), 30_000);
    stops.push(() => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('kz:data-changed', onChanged);
      clearInterval(poll);
    });
  }
  return () => {
    refCount--;
    // Keep feeds alive across route changes; the shell never unmounts in practice.
  };
}

export async function markRead(ids: string[]) {
  if (!ids.length) return;
  const t = live.now();
  alerts.set(alerts.get().map((a) => (ids.includes(a.id) && !a.readAt ? { ...a, readAt: t } : a)));
  try {
    await api.markAlertsRead(ids);
  } catch {
    /* optimistic */
  }
}

/* ───────────── hooks ───────────── */

function useStore<T>(s: { get: () => T; sub: (l: L) => () => void }, server: T): T {
  return useSyncExternalStore(s.sub, s.get, () => server);
}

export const useQuote = (root: Root) => useStore(quotes[root], emptyQuote);
export const useSnapshot = () => useStore(snapshot, null);
export const useAlerts = () => useStore(alerts, EMPTY_ALERTS);
export const useLatestAlert = () => useStore(latestAlert, null);
export const useSettings = () => useStore(settings, null);
export const useAccounts = () => useStore(accounts, EMPTY_ACCOUNTS);
export const useTrades = () => useStore(trades, null);

const EMPTY_ALERTS: Alert[] = [];
const EMPTY_ACCOUNTS: Account[] = [];

export function useSessions(): SessionWindow[] {
  const s = useSettings();
  return s?.engine.sessions ?? DEFAULT_SESSIONS;
}
const DEFAULT_SESSIONS = defaultEngineConfig().sessions;

/** P&L of one trade in dollars (fees included). */
export function tradePnl(t: Trade): number {
  const dir = t.side === 'Long' ? 1 : -1;
  return (t.exit - t.entry) * dir * t.mult * t.qty - (t.fees ?? 0);
}

export interface DayRisk {
  pnl: number;
  count: number;
  limit: number | null;
  account: Account | null;
}

/** Today's P&L (ET calendar date) for the active account vs its daily loss limit. */
export function useDayRisk(now: number): DayRisk {
  const list = useTrades();
  const s = useSettings();
  const accts = useAccounts();
  const account = accts.find((a) => a.id === s?.activeAccountId) ?? accts[0] ?? null;
  const today = dateInTz(now, s?.ui.timezone || 'America/New_York');
  const todays = (list ?? []).filter((t) => t.date === today && (!account || !t.accountId || t.accountId === account.id));
  return {
    pnl: todays.reduce((a, t) => a + tradePnl(t), 0),
    count: todays.length,
    limit: account?.rules.dailyLossLimit ?? null,
    account,
  };
}

const tzFmt = new Map<string, Intl.DateTimeFormat>();
/** YYYY-MM-DD of instant t in a timezone (journal dates use the trader's settings.ui.timezone). */
export function dateInTz(t: number, tz: string): string {
  let f = tzFmt.get(tz);
  if (!f) {
    try {
      f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' });
    } catch {
      f = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' });
    }
    tzFmt.set(tz, f);
  }
  return f.format(t);
}
