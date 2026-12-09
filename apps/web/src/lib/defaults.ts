import type { Account, UserSettings } from '@kz/core';
import { defaultEngineConfig } from './engine-bridge';

/** Default settings for a new user (and demo mode). Engine config = DEFAULT_ENGINE_CONFIG from @kz/engine. */
export function defaultSettings(): UserSettings {
  return {
    engine: defaultEngineConfig(),
    notifications: { push: true, sound: true, kinds: ['armed', 'trigger', 'outcome'], minScore: 60 },
    data: {},
    ui: { theme: 'dark', defaultRoot: 'NQ', orderEntry: false, timezone: 'America/Denver' },
  };
}

/** Section-wise merge so stored rows missing newer keys still get defaults. */
export function mergeSettings(base: UserSettings, patch: Partial<UserSettings> | null | undefined): UserSettings {
  if (!patch) return base;
  return {
    engine: { ...base.engine, ...(patch.engine ?? {}) },
    notifications: { ...base.notifications, ...(patch.notifications ?? {}) },
    data: { ...base.data, ...(patch.data ?? {}) },
    ui: { ...base.ui, ...(patch.ui ?? {}) },
    activeAccountId: patch.activeAccountId !== undefined ? patch.activeAccountId : base.activeAccountId,
  };
}

export const DEFAULT_ACCOUNT: Account = {
  id: 'paper-default',
  name: 'Paper',
  kind: 'paper',
  broker: 'paper',
  startBalance: 50_000,
  rules: { preset: 'custom', dailyLossLimit: 1_000, drawdownMode: 'none' },
};
