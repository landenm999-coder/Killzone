/** localStorage-backed demo store. Survives reloads; no network. */
import type { Account, Alert, JournalDay, Trade, UserSettings } from '@kz/core';
import { DEFAULT_ACCOUNT, defaultSettings, mergeSettings } from '../defaults';
import { seedTrades, seedJournal } from './seed';

const PREFIX = 'kz.demo.';
const mem = new Map<string, string>();

function storage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  return { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => void mem.set(k, v), removeItem: (k) => void mem.delete(k) };
}

export function read<T>(key: string, fallback: () => T): T {
  try {
    const raw = storage().getItem(PREFIX + key);
    if (raw != null) return JSON.parse(raw) as T;
  } catch { /* corrupted entry: fall through */ }
  const v = fallback();
  write(key, v);
  return v;
}

export function write<T>(key: string, v: T): void {
  try {
    storage().setItem(PREFIX + key, JSON.stringify(v));
  } catch (e) {
    // Quota exceeded: keep going in memory so the session still works.
    mem.set(PREFIX + key, JSON.stringify(v));
    console.warn('[killzone demo] localStorage write failed', e);
  }
}

export function remove(key: string): void {
  storage().removeItem(PREFIX + key);
}

export const demoStore = {
  settings(): UserSettings {
    return mergeSettings(defaultSettings(), read<Partial<UserSettings> | null>('settings', () => null));
  },
  saveSettings(patch: Partial<UserSettings>): UserSettings {
    const next = mergeSettings(demoStore.settings(), patch);
    write('settings', next);
    return next;
  },
  trades(): Trade[] {
    return read<Trade[]>('trades', seedTrades);
  },
  setTrades(ts: Trade[]): void {
    write('trades', ts);
  },
  journal(): JournalDay[] {
    return read<JournalDay[]>('journal', seedJournal);
  },
  setJournal(ds: JournalDay[]): void {
    write('journal', ds);
  },
  accounts(): Account[] {
    return read<Account[]>('accounts', () => [DEFAULT_ACCOUNT]);
  },
  setAccounts(as: Account[]): void {
    write('accounts', as);
  },
  alerts(): Alert[] {
    return read<Alert[]>('alerts', () => []);
  },
  setAlerts(as: Alert[]): void {
    write('alerts', as.slice(0, 300));
  },
  pushOn(): boolean {
    return read<boolean>('push', () => false);
  },
  setPushOn(on: boolean): void {
    write('push', on);
  },
};

/** Clears every demo key (used by "reset demo data"). */
export function resetDemo(): void {
  if (typeof window === 'undefined') return;
  for (const k of Object.keys(window.localStorage)) if (k.startsWith(PREFIX)) window.localStorage.removeItem(k);
}
