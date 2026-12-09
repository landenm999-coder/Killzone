'use client';
/**
 * Client-side journal store shared by /trades, /journal, /analytics and the global TradeFormDialog.
 * One in-memory copy of the trades list (from `@/lib/api`), optimistic writes, subscribers via
 * useSyncExternalStore so every mounted view updates together.
 */
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { Account, JournalDay, Trade, UserSettings } from '@kz/core';
import * as api from '@/lib/api';
import { now as liveNow, onClock } from '@/lib/live';
import { withCalc, type CalcTrade } from './lib/calc';
import { isSample } from './lib/constants';
import { planImport } from './lib/csv';
import { sampleJournal, sampleTrades } from './lib/sample';
import { dateIn } from './lib/time';

/* ───────── generic tiny store ───────── */

type Status = 'idle' | 'loading' | 'ready' | 'error';

function createStore<T>(initial: T) {
  let state = initial;
  const ls = new Set<() => void>();
  return {
    get: () => state,
    set(next: T | ((s: T) => T)) {
      state = typeof next === 'function' ? (next as (s: T) => T)(state) : next;
      ls.forEach((l) => l());
    },
    subscribe(l: () => void) {
      ls.add(l);
      return () => ls.delete(l);
    },
  };
}

/* ───────── trades ───────── */

interface TradesState {
  status: Status;
  trades: Trade[];
  error?: unknown;
}

const tradesStore = createStore<TradesState>({ status: 'idle', trades: [] });
const SERVER_TRADES: TradesState = { status: 'idle', trades: [] };

export async function loadTrades(force = false): Promise<void> {
  const s = tradesStore.get();
  if (!force && (s.status === 'loading' || s.status === 'ready')) return;
  tradesStore.set((x) => ({ ...x, status: x.status === 'ready' ? 'ready' : 'loading', error: undefined }));
  try {
    const trades = await api.listTrades();
    tradesStore.set({ status: 'ready', trades });
  } catch (error) {
    tradesStore.set((x) => ({ ...x, status: 'error', error }));
  }
}

export function useTrades() {
  const s = useSyncExternalStore(tradesStore.subscribe, tradesStore.get, () => SERVER_TRADES);
  useEffect(() => {
    void loadTrades();
  }, []);
  const all = useMemo(() => withCalc(s.trades), [s.trades]);
  return { ...s, all, reload: () => loadTrades(true) };
}

export function getTrades(): Trade[] {
  return tradesStore.get().trades;
}

function upsertLocal(t: Trade) {
  tradesStore.set((s) => ({ ...s, trades: s.trades.filter((x) => x.id !== t.id).concat(t) }));
}
function removeLocal(id: string) {
  tradesStore.set((s) => ({ ...s, trades: s.trades.filter((x) => x.id !== id) }));
}

export function newTradeId(): string {
  return 't-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
}

/** Optimistic save; rolls back on failure and rethrows. */
export async function saveTrade(t: Trade): Promise<Trade> {
  const prev = tradesStore.get().trades.find((x) => x.id === t.id);
  const stamped: Trade = { ...t, updatedAt: liveNow(), createdAt: t.createdAt ?? liveNow() };
  upsertLocal(stamped);
  try {
    const saved = await api.saveTrade(stamped);
    upsertLocal(saved ?? stamped);
    return saved ?? stamped;
  } catch (e) {
    if (prev) upsertLocal(prev);
    else removeLocal(t.id);
    throw e;
  }
}

/** Optimistic delete. Returns an undo function that re-saves the trade. */
export async function deleteTrade(id: string): Promise<() => Promise<void>> {
  const prev = tradesStore.get().trades.find((x) => x.id === id);
  removeLocal(id);
  try {
    await api.deleteTrade(id);
  } catch (e) {
    if (prev) upsertLocal(prev);
    throw e;
  }
  return async () => {
    if (prev) await saveTrade(prev);
  };
}

/** Import with the same dedupe rules as the preview (ids + look-alikes). */
export async function importTradesDeduped(incoming: Trade[]): Promise<{ added: number; skipped: number }> {
  const plan = planImport(incoming, tradesStore.get().trades);
  if (!plan.add.length) return { added: 0, skipped: incoming.length };
  const res = await api.importTrades(plan.add);
  await loadTrades(true);
  return { added: res.added, skipped: incoming.length - res.added };
}

export async function loadSampleData(ctx: { tz: string; today: string; accountId?: string }) {
  const trades = sampleTrades({ lastDate: ctx.today, tz: ctx.tz, accountId: ctx.accountId, now: liveNow() });
  await api.importTrades(trades);
  const days = sampleJournal(trades);
  await Promise.all(days.map((d) => api.saveJournalDay(d)));
  invalidateJournal();
  await loadTrades(true);
  return trades.length;
}

export async function clearSampleData() {
  const ids = tradesStore.get().trades.filter(isSample).map((t) => t.id);
  tradesStore.set((s) => ({ ...s, trades: s.trades.filter((t) => !isSample(t)) }));
  for (const id of ids) await api.deleteTrade(id);
  return ids.length;
}

/* ───────── journal days ───────── */

const journalStore = createStore<{ days: Record<string, JournalDay>; loaded: Set<string>; version: number }>({ days: {}, loaded: new Set(), version: 0 });

function invalidateJournal() {
  journalStore.set((s) => ({ ...s, loaded: new Set(), version: s.version + 1 }));
}

/** Loads journal days for [from, to] (inclusive) once per range. */
export function useJournalDays(from: string, to: string) {
  const s = useSyncExternalStore(journalStore.subscribe, journalStore.get, journalStore.get);
  const key = from + '|' + to;
  const [err, setErr] = useState<unknown>(null);
  useEffect(() => {
    if (journalStore.get().loaded.has(key)) return;
    let live = true;
    api.listJournalDays(from, to).then(
      (ds) => {
        if (!live) return;
        journalStore.set((x) => {
          const days = { ...x.days };
          for (const d of ds) days[d.date] = d;
          const loaded = new Set(x.loaded);
          loaded.add(key);
          return { ...x, days, loaded };
        });
      },
      (e) => live && setErr(e),
    );
    return () => {
      live = false;
    };
  }, [key, from, to, s.version]);
  return { days: s.days, loaded: s.loaded.has(key), error: err };
}

export function getJournalDay(date: string): JournalDay {
  return journalStore.get().days[date] ?? { date, plan: '', review: '', mood: [] };
}

export function setJournalDayLocal(d: JournalDay) {
  journalStore.set((x) => ({ ...x, days: { ...x.days, [d.date]: d } }));
}

export async function persistJournalDay(d: JournalDay) {
  setJournalDayLocal(d);
  return api.saveJournalDay(d);
}

/* ───────── settings / accounts / clock ───────── */

interface Ctx {
  settings: UserSettings | null;
  accounts: Account[];
  status: Status;
}
const ctxStore = createStore<Ctx>({ settings: null, accounts: [], status: 'idle' });
const SERVER_CTX: Ctx = { settings: null, accounts: [], status: 'idle' };

async function loadCtx() {
  if (ctxStore.get().status !== 'idle') return;
  ctxStore.set((s) => ({ ...s, status: 'loading' }));
  try {
    const [settings, accounts] = await Promise.all([api.getSettings(), api.listAccounts().catch(() => [] as Account[])]);
    ctxStore.set({ settings, accounts, status: 'ready' });
  } catch {
    ctxStore.set((s) => ({ ...s, status: 'error' }));
  }
}

const FALLBACK_TZ = 'America/New_York';

/** Current trading date in tz, updating when the (live or replay) clock crosses midnight. */
export function useToday(tz: string): string {
  const [today, setToday] = useState(() => (typeof window === 'undefined' ? '' : dateIn(liveNow(), tz)));
  useEffect(() => {
    setToday(dateIn(liveNow(), tz));
    return onClock((t) => {
      const d = dateIn(t, tz);
      setToday((p) => (p === d ? p : d));
    });
  }, [tz]);
  return today;
}

/** Settings-derived context every journal view needs. */
export function useJournalContext() {
  const c = useSyncExternalStore(ctxStore.subscribe, ctxStore.get, () => SERVER_CTX);
  useEffect(() => {
    void loadCtx();
  }, []);
  const tz = c.settings?.ui.timezone || FALLBACK_TZ;
  const today = useToday(tz);
  const account = c.accounts.find((a) => a.id === c.settings?.activeAccountId) ?? c.accounts[0] ?? null;
  return {
    ready: c.status === 'ready' || c.status === 'error',
    settings: c.settings,
    accounts: c.accounts,
    account,
    tz,
    today,
    dailyLossLimit: account?.rules.dailyLossLimit ?? 0,
    startBalance: account?.startBalance ?? 0,
    demo: api.isDemo(),
  };
}

export type JournalContext = ReturnType<typeof useJournalContext>;
export type { CalcTrade };
