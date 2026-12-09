'use client';
import { useEffect, useState } from 'react';
import type { Setup } from '@kz/core';
import { listSetups } from '@/lib/api';
import { subscribeDemoSetups } from '@/lib/live';
import { zonedToEpoch } from './lib/time';

const cache = new Map<string, Setup[]>();

/**
 * Detected setups whose sweep falls in [fromDate, toDate] (trader-tz dates, inclusive).
 * In demo mode it also follows the replay so setups appear as they form.
 */
export function useSetups(fromDate: string | undefined, toDate: string | undefined, tz: string) {
  const key = `${fromDate}|${toDate}|${tz}`;
  const [state, setState] = useState<{ setups: Setup[]; loading: boolean; error: unknown }>(() => ({ setups: cache.get(key) ?? [], loading: !cache.has(key), error: null }));
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (!fromDate || !toDate) {
      setState({ setups: [], loading: false, error: null });
      return;
    }
    let live = true;
    const from = zonedToEpoch(fromDate, '00:00', tz) - 6 * 3600_000; // include the prior Globex evening (Asia)
    const to = zonedToEpoch(toDate, '23:59', tz) + 60_000;
    setState((s) => ({ ...s, setups: cache.get(key) ?? s.setups, loading: !cache.has(key), error: null }));
    listSetups({ from, to }).then(
      (setups) => {
        cache.set(key, setups);
        if (live) setState({ setups, loading: false, error: null });
      },
      (error) => live && setState((s) => ({ ...s, loading: false, error })),
    );
    const unsub = subscribeDemoSetups((all) => {
      if (!live) return;
      const setups = all.filter((s) => s.createdAt >= from && s.createdAt < to);
      cache.set(key, setups);
      setState({ setups, loading: false, error: null });
    });
    return () => {
      live = false;
      unsub();
    };
  }, [key, fromDate, toDate, tz, nonce]);

  return { ...state, retry: () => setNonce((n) => n + 1) };
}
