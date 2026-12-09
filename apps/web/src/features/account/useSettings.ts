'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { UserSettings } from '@kz/core';
import { getSettings, saveSettings } from '@/lib/api';
import { toast } from '@/components/ui';
import { refreshAccountData } from '@/components/shell/runtime';

/**
 * Settings with optimistic section-wise patches (same merge rule as lib/api's mergeSettings).
 * Shared by /account and /playbook.
 */
export function useSettings() {
  const [settings, setSettings] = useState<UserSettings | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const latest = useRef<UserSettings | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const s = await getSettings();
      latest.current = s;
      setSettings(s);
    } catch (e) {
      setError(e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const patch = useCallback(async (p: Partial<UserSettings>, opts: { quiet?: boolean } = {}) => {
    const prev = latest.current;
    if (prev) {
      const next: UserSettings = {
        engine: { ...prev.engine, ...(p.engine ?? {}) },
        notifications: { ...prev.notifications, ...(p.notifications ?? {}) },
        data: { ...prev.data, ...(p.data ?? {}) },
        ui: { ...prev.ui, ...(p.ui ?? {}) },
        activeAccountId: p.activeAccountId !== undefined ? p.activeAccountId : prev.activeAccountId,
      };
      latest.current = next;
      setSettings(next);
    }
    try {
      const saved = await saveSettings(p);
      latest.current = saved;
      setSettings(saved);
      void refreshAccountData(); // keep the shell (top strip, desk) in sync
      return saved;
    } catch (e) {
      if (prev) {
        latest.current = prev;
        setSettings(prev);
      }
      if (!opts.quiet) toast({ title: 'Couldn’t save settings', body: e instanceof Error ? e.message : undefined, tone: 'bear' });
      throw e;
    }
  }, []);

  return { settings, error, loading, reload: load, patch };
}
