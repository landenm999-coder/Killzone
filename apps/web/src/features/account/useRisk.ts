'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useNow } from '@/hooks/useNow';
import type { Account, Trade, UserSettings } from '@kz/core';
import { computeRiskStatus, tradesForAccount, type RiskReport } from '@kz/broker';
import { listAccounts, listTrades } from '@/lib/api';

/**
 * Market clock for account risk (real time, or the replay clock in demo mode — the same clock the
 * shell's top strip uses, so "today" agrees everywhere). Quantised to 30 s: enough for flat-by
 * countdowns and the 18:00 ET trading-day rollover.
 */
export function useRiskClock(): number {
  const now = useNow(30_000);
  return now || 0;
}

export function useAccountsAndTrades() {
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [trades, setTrades] = useState<Trade[] | null>(null);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [a, t] = await Promise.all([listAccounts(), listTrades()]);
      setAccounts(a);
      setTrades(t);
    } catch (e) {
      setError(e);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { accounts, setAccounts, trades, error, reload: load };
}

/** The account trades are attributed to when they carry no accountId. */
export function defaultAccountId(accounts: Account[], settings: UserSettings | null): string | undefined {
  const active = settings?.activeAccountId;
  if (active && accounts.some((a) => a.id === active)) return active;
  return accounts[0]?.id;
}

export function useRisk(account: Account | undefined, accounts: Account[], trades: Trade[] | null, settings: UserSettings | null, now: number) {
  return useMemo<{ report: RiskReport; trades: Trade[] } | null>(() => {
    if (!account || !trades || !now) return null;
    const mine = tradesForAccount(trades, account, defaultAccountId(accounts, settings));
    return { report: computeRiskStatus(account, mine, now, { timezone: settings?.ui.timezone }), trades: mine };
  }, [account, accounts, trades, settings, now]);
}
