/** Row shapes of the Supabase schema (supabase/migrations) and mappers to @kz/core types. Shared by client and server. */
import type { Account, Alert, AlertKind, DataQuality, JournalDay, Root, Setup, Trade, UserSettings } from '@kz/core';

export interface TradeRow {
  id: string; user_id?: string; account_id: string | null; date: string; time: string | null; exit_time: string | null;
  symbol: string; side: 'Long' | 'Short'; qty: number; entry: number; exit: number; stop: number | null; fees: number | null;
  mult: number; setup_id: string | null; setup_tag: string | null; mistakes: string[] | null; rating: number | null;
  notes: string | null; imgs: string[] | null; source: string; created_at?: string; updated_at?: string;
}

export function tradeFromRow(r: TradeRow): Trade {
  return {
    id: r.id, accountId: r.account_id ?? undefined, date: r.date, time: r.time ?? undefined, exitTime: r.exit_time ?? undefined,
    symbol: r.symbol, side: r.side, qty: Number(r.qty), entry: Number(r.entry), exit: Number(r.exit),
    stop: r.stop == null ? undefined : Number(r.stop), fees: r.fees == null ? undefined : Number(r.fees), mult: Number(r.mult),
    setupId: r.setup_id ?? undefined, setupTag: r.setup_tag ?? undefined, mistakes: r.mistakes ?? [],
    rating: r.rating ?? undefined, notes: r.notes ?? undefined, imgs: r.imgs ?? [], source: r.source as Trade['source'],
    createdAt: r.created_at ? Date.parse(r.created_at) : undefined, updatedAt: r.updated_at ? Date.parse(r.updated_at) : undefined,
  };
}

export function tradeToRow(t: Trade): Omit<TradeRow, 'user_id' | 'created_at' | 'updated_at'> {
  return {
    id: t.id, account_id: t.accountId ?? null, date: t.date, time: t.time ?? null, exit_time: t.exitTime ?? null,
    symbol: t.symbol, side: t.side, qty: t.qty, entry: t.entry, exit: t.exit, stop: t.stop ?? null, fees: t.fees ?? null,
    mult: t.mult, setup_id: t.setupId ?? null, setup_tag: t.setupTag ?? null, mistakes: t.mistakes ?? [],
    rating: t.rating ?? null, notes: t.notes ?? null, imgs: t.imgs ?? [], source: t.source,
  };
}

export interface JournalRow { date: string; plan: string | null; review: string | null; mood: string[] | null }
export const journalFromRow = (r: JournalRow): JournalDay => ({ date: r.date, plan: r.plan ?? '', review: r.review ?? '', mood: r.mood ?? [] });
export const journalToRow = (d: JournalDay): JournalRow => ({ date: d.date, plan: d.plan, review: d.review, mood: d.mood });

export interface SetupRow {
  id: string; user_id?: string; symbol: string; tf: string; direction: string; stage: string; score: number; quality: string;
  confirmed: boolean; diverged: boolean; payload: Setup; created_at: string; updated_at: string;
}

export function setupFromRow(r: SetupRow): Setup {
  // payload is the full Setup; columns win for the fields the scanner updates.
  return { ...r.payload, stage: r.stage as Setup['stage'], score: r.score, quality: r.quality as DataQuality, confirmed: r.confirmed, diverged: r.diverged };
}

export function setupToRow(s: Setup, userId: string): SetupRow {
  return {
    id: s.id, user_id: userId, symbol: s.root, tf: s.tf, direction: s.direction, stage: s.stage, score: Math.round(s.score),
    quality: s.quality, confirmed: !!s.confirmed, diverged: !!s.diverged, payload: s,
    created_at: new Date(s.createdAt).toISOString(), updated_at: new Date(s.updatedAt).toISOString(),
  };
}

export interface AlertRow {
  id: string; user_id?: string; key: string | null; setup_id: string | null; kind: string; title: string; body: string;
  symbol: string | null; price: number | null; quality: string; t: string; read_at: string | null; created_at?: string;
}

export function alertFromRow(r: AlertRow): Alert {
  return {
    id: r.id, setupId: r.setup_id ?? undefined, kind: r.kind as AlertKind, t: Date.parse(r.t), root: (r.symbol as Root) ?? undefined,
    title: r.title, body: r.body, price: r.price ?? undefined, quality: r.quality as DataQuality, readAt: r.read_at ? Date.parse(r.read_at) : undefined,
  };
}

export interface AccountRow {
  id: string; user_id?: string; name: string; kind: Account['kind']; broker: Account['broker']; firm: string | null;
  rules: Account['rules']; start_balance: number; created_at?: string;
}
export const accountFromRow = (r: AccountRow): Account => ({
  id: r.id, name: r.name, kind: r.kind, broker: r.broker, firm: r.firm ?? undefined, rules: r.rules, startBalance: Number(r.start_balance),
});
export const accountToRow = (a: Account): AccountRow => ({
  id: a.id, name: a.name, kind: a.kind, broker: a.broker, firm: a.firm ?? null, rules: a.rules, start_balance: a.startBalance,
});

export interface SettingsRow {
  user_id: string; engine: Partial<UserSettings['engine']> | null; notifications: Partial<UserSettings['notifications']> | null;
  data: Partial<UserSettings['data']> | null; risk: unknown; ui: Partial<UserSettings['ui']> | null; active_account_id: string | null;
}

export function settingsPatchFromRow(r: SettingsRow): Partial<UserSettings> {
  return {
    engine: (r.engine ?? {}) as UserSettings['engine'],
    notifications: (r.notifications ?? {}) as UserSettings['notifications'],
    data: (r.data ?? {}) as UserSettings['data'],
    ui: (r.ui ?? {}) as UserSettings['ui'],
    activeAccountId: r.active_account_id ?? undefined,
  };
}
