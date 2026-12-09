/**
 * Client data API (docs/API.md). UI code imports only this module (and @/lib/live) for data.
 * Demo mode (no Supabase env): localStorage store + fixture replay. Real mode: Supabase (RLS) + /api routes.
 */
import type {
  Account, Alert, JournalDay, QualifiedBar, Root, Setup, SetupStage, Timeframe, Trade, Unsubscribe, UserSettings,
} from '@kz/core';
import { resampleBars } from '@kz/data';
import { isDemoEnv, publicEnv } from './env';
import { defaultSettings, mergeSettings, DEFAULT_ACCOUNT } from './defaults';
import { demoStore } from './demo/store';
import { demoReplay } from './demo/replay';
import { demoScreenshotUrl, demoUploadScreenshot } from './demo/screenshots';
import {
  accountFromRow, accountToRow, alertFromRow, journalFromRow, journalToRow, settingsPatchFromRow, setupFromRow, tradeFromRow, tradeToRow,
  type AccountRow, type AlertRow, type JournalRow, type SettingsRow, type SetupRow, type TradeRow,
} from './db';
import { currentPushSubscription, pushSupported, registerServiceWorker, requestPermission, urlBase64ToUint8Array } from './push-client';

export type { Unsubscribe };

export function isDemo(): boolean {
  return isDemoEnv();
}

/** Lazy import so the Supabase client never loads in demo mode. */
async function sb() {
  const m = await import('./supabase/browser');
  return { client: m.supabaseBrowser(), uid: m.currentUserId };
}

function check<T>(res: { data: T; error: { message: string } | null }, what: string): T {
  if (res.error) throw new Error(`${what}: ${res.error.message}`);
  return res.data;
}

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { 'content-type': 'application/json', ...(init?.headers ?? {}) } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((body as { error?: string }).error || `${url} failed (${res.status})`);
  return body as T;
}

const tradeSig = (t: Trade) => [t.date, t.time ?? '', t.symbol, t.side, t.qty, t.entry, t.exit].join('|');

/* ───────────────────────── Settings ───────────────────────── */

export async function getSettings(): Promise<UserSettings> {
  if (isDemo()) return demoStore.settings();
  const { client } = await sb();
  const row = check(await client.from('settings').select('*').maybeSingle(), 'Load settings') as SettingsRow | null;
  return mergeSettings(defaultSettings(), row ? settingsPatchFromRow(row) : null);
}

export async function saveSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  if (isDemo()) return demoStore.saveSettings(patch);
  const { client, uid } = await sb();
  const next = mergeSettings(await getSettings(), patch);
  check(
    await client.from('settings').upsert({
      user_id: await uid(), engine: next.engine, notifications: next.notifications, data: next.data, ui: next.ui,
      active_account_id: next.activeAccountId ?? null,
    }),
    'Save settings',
  );
  return next;
}

/* ───────────────────────── Trades ───────────────────────── */

export async function listTrades(): Promise<Trade[]> {
  if (isDemo()) return demoStore.trades().slice().sort(byDateDesc);
  const { client } = await sb();
  const rows: TradeRow[] = [];
  // PostgREST caps rows per request; page through.
  for (let from = 0; ; from += 1000) {
    const page = check(await client.from('trades').select('*').order('date', { ascending: false }).order('time', { ascending: false }).range(from, from + 999), 'Load trades') as TradeRow[];
    rows.push(...page);
    if (page.length < 1000) break;
  }
  return rows.map(tradeFromRow);
}

function byDateDesc(a: Trade, b: Trade): number {
  return (b.date + (b.time ?? '')).localeCompare(a.date + (a.time ?? ''));
}

export async function saveTrade(t: Trade): Promise<Trade> {
  const now = Date.now();
  const trade: Trade = { ...t, id: t.id || newId(), mistakes: t.mistakes ?? [], createdAt: t.createdAt ?? now, updatedAt: now };
  if (isDemo()) {
    const all = demoStore.trades();
    const i = all.findIndex((x) => x.id === trade.id);
    if (i >= 0) all[i] = trade; else all.push(trade);
    demoStore.setTrades(all);
    return trade;
  }
  const { client } = await sb();
  const row = check(await client.from('trades').upsert(tradeToRow(trade)).select('*').single(), 'Save trade') as TradeRow;
  return tradeFromRow(row);
}

export async function deleteTrade(id: string): Promise<void> {
  if (isDemo()) {
    demoStore.setTrades(demoStore.trades().filter((t) => t.id !== id));
    return;
  }
  const { client } = await sb();
  check(await client.from('trades').delete().eq('id', id), 'Delete trade');
}

/** Adds trades not already present (same id, or same date/time/symbol/side/qty/entry/exit). */
export async function importTrades(ts: Trade[]): Promise<{ added: number; skipped: number }> {
  const existing = await listTrades();
  const ids = new Set(existing.map((t) => t.id));
  const sigs = new Set(existing.map(tradeSig));
  const now = Date.now();
  const fresh: Trade[] = [];
  for (const t of ts) {
    const withId = { ...t, id: t.id || newId(), mistakes: t.mistakes ?? [], createdAt: t.createdAt ?? now, updatedAt: now };
    const sig = tradeSig(withId);
    if (ids.has(withId.id) || sigs.has(sig)) continue;
    ids.add(withId.id);
    sigs.add(sig);
    fresh.push(withId);
  }
  if (fresh.length) {
    if (isDemo()) demoStore.setTrades([...demoStore.trades(), ...fresh]);
    else {
      const { client } = await sb();
      for (let i = 0; i < fresh.length; i += 500) check(await client.from('trades').insert(fresh.slice(i, i + 500).map(tradeToRow)), 'Import trades');
    }
  }
  return { added: fresh.length, skipped: ts.length - fresh.length };
}

export async function uploadScreenshot(file: File): Promise<{ path: string; url: string }> {
  if (isDemo()) return demoUploadScreenshot(file);
  if (file.size > 10 * 1024 * 1024) throw new Error('Screenshot is larger than 10 MB.');
  const { client, uid } = await sb();
  const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '') || 'png';
  const path = `${await uid()}/${newId()}.${ext}`;
  check(await client.storage.from('screenshots').upload(path, file, { contentType: file.type || 'image/png', upsert: false }), 'Upload screenshot');
  return { path, url: screenshotUrl(path) };
}

/** Synchronous URL for a stored screenshot. Real mode goes through /api/screenshot (auth-checked, redirects to a signed URL). */
export function screenshotUrl(path: string): string {
  if (!path) return '';
  if (path.startsWith('data:') || path.startsWith('http') || path.startsWith('blob:')) return path;
  if (isDemo() || path.startsWith('demo/')) return demoScreenshotUrl(path);
  return `/api/screenshot?path=${encodeURIComponent(path)}`;
}

/* ───────────────────────── Journal ───────────────────────── */

export async function listJournalDays(from: string, to: string): Promise<JournalDay[]> {
  if (isDemo()) return demoStore.journal().filter((d) => d.date >= from && d.date <= to).sort((a, b) => a.date.localeCompare(b.date));
  const { client } = await sb();
  const rows = check(await client.from('journal_days').select('date,plan,review,mood').gte('date', from).lte('date', to).order('date'), 'Load journal') as JournalRow[];
  return rows.map(journalFromRow);
}

export async function saveJournalDay(d: JournalDay): Promise<JournalDay> {
  const day: JournalDay = { date: d.date, plan: d.plan ?? '', review: d.review ?? '', mood: d.mood ?? [] };
  if (isDemo()) {
    const all = demoStore.journal().filter((x) => x.date !== day.date);
    const empty = !day.plan && !day.review && !day.mood.length;
    demoStore.setJournal(empty ? all : [...all, day]);
    return day;
  }
  const { client, uid } = await sb();
  check(await client.from('journal_days').upsert({ user_id: await uid(), ...journalToRow(day) }), 'Save journal day');
  return day;
}

/* ───────────────────────── Setups & alerts ───────────────────────── */

export async function listSetups(f: { from?: number; to?: number; root?: Root; stages?: SetupStage[] } = {}): Promise<Setup[]> {
  let out: Setup[];
  if (isDemo()) {
    out = await demoReplay().currentSetups();
  } else {
    const { client } = await sb();
    let q = client.from('setups').select('*').order('created_at', { ascending: false }).limit(1000);
    if (f.from != null) q = q.gte('created_at', new Date(f.from).toISOString());
    if (f.to != null) q = q.lt('created_at', new Date(f.to).toISOString());
    if (f.root) q = q.eq('symbol', f.root);
    if (f.stages?.length) q = q.in('stage', f.stages);
    out = (check(await q, 'Load setups') as SetupRow[]).map(setupFromRow);
  }
  return out
    .filter((s) => (f.from == null || s.createdAt >= f.from) && (f.to == null || s.createdAt < f.to))
    .filter((s) => !f.root || s.root === f.root)
    .filter((s) => !f.stages?.length || f.stages.includes(s.stage))
    .sort((a, b) => b.createdAt - a.createdAt);
}

export async function getSetup(id: string): Promise<Setup | null> {
  if (isDemo()) return (await demoReplay().currentSetups()).find((s) => s.id === id) ?? null;
  const { client } = await sb();
  const row = check(await client.from('setups').select('*').eq('id', id).maybeSingle(), 'Load setup') as SetupRow | null;
  return row ? setupFromRow(row) : null;
}

export async function listAlerts(limit = 50): Promise<Alert[]> {
  if (isDemo()) {
    await demoReplay().ready();
    return demoStore.alerts().slice().sort((a, b) => b.t - a.t).slice(0, limit);
  }
  const { client } = await sb();
  const rows = check(await client.from('alerts').select('*').order('t', { ascending: false }).limit(limit), 'Load alerts') as AlertRow[];
  return rows.map(alertFromRow);
}

export async function markAlertsRead(ids: string[]): Promise<void> {
  if (!ids.length) return;
  if (isDemo()) {
    const now = Date.now();
    const set = new Set(ids);
    demoStore.setAlerts(demoStore.alerts().map((a) => (set.has(a.id) && !a.readAt ? { ...a, readAt: now } : a)));
    return;
  }
  const { client } = await sb();
  check(await client.from('alerts').update({ read_at: new Date().toISOString() }).in('id', ids).is('read_at', null), 'Mark alerts read');
}

/** New alerts as they happen (demo: replay transitions; real: Supabase Realtime inserts on `alerts`). */
export function subscribeAlerts(cb: (a: Alert) => void): Unsubscribe {
  if (isDemo()) return demoReplay().onAlert(cb);
  let closed = false;
  let cleanup: (() => void) | null = null;
  void sb().then(({ client }) => {
    if (closed) return;
    const channel = client
      .channel(`alerts-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'alerts' }, (payload) => cb(alertFromRow(payload.new as AlertRow)))
      .subscribe();
    cleanup = () => void client.removeChannel(channel);
  }).catch((e) => console.error('[killzone] alerts subscription failed', e));
  return () => {
    closed = true;
    cleanup?.();
  };
}

/* ───────────────────────── Bars ───────────────────────── */

export interface BarsResponse {
  bars: QualifiedBar[];
  /** Ratio and status of the synthetic tail (null when no proxy data). */
  synthetic: { ratio: number | null; samples: number; lastRealT: number | null; syntheticFrom: number | null; lowConfidence: boolean } | null;
  quality: QualifiedBar['quality'];
}

/** Merged futures bars: delayed futures + synthetic tail (real mode), replay bars (demo). */
export async function getBars(root: Root, tf: Timeframe, from: number, to: number): Promise<QualifiedBar[]> {
  if (isDemo()) {
    const bars = await demoReplay().closedBars(root, from, to);
    return tf === '1m' ? bars : resampleBars(bars, tf);
  }
  return (await fetchBars(root, tf, from, to)).bars;
}

/** Real mode: full /api/bars response including synthetic ratio (used by @/lib/live). */
export async function fetchBars(root: Root, tf: Timeframe, from: number, to: number): Promise<BarsResponse> {
  const q = new URLSearchParams({ root, tf, from: String(Math.floor(from)), to: String(Math.ceil(to)) });
  return jsonFetch<BarsResponse>(`/api/bars?${q}`, { cache: 'no-store' });
}

/* ───────────────────────── Accounts ───────────────────────── */

export async function listAccounts(): Promise<Account[]> {
  if (isDemo()) return demoStore.accounts();
  const { client } = await sb();
  const rows = check(await client.from('accounts').select('*').order('created_at'), 'Load accounts') as AccountRow[];
  return rows.length ? rows.map(accountFromRow) : [DEFAULT_ACCOUNT];
}

export async function saveAccount(a: Account): Promise<Account> {
  const acc = { ...a, id: a.id || newId() };
  if (isDemo()) {
    const all = demoStore.accounts();
    const i = all.findIndex((x) => x.id === acc.id);
    if (i >= 0) all[i] = acc; else all.push(acc);
    demoStore.setAccounts(all);
    return acc;
  }
  const { client } = await sb();
  const row = check(await client.from('accounts').upsert(accountToRow(acc)).select('*').single(), 'Save account') as AccountRow;
  return accountFromRow(row);
}

export async function deleteAccount(id: string): Promise<void> {
  if (isDemo()) {
    demoStore.setAccounts(demoStore.accounts().filter((a) => a.id !== id));
    return;
  }
  const { client } = await sb();
  check(await client.from('accounts').delete().eq('id', id), 'Delete account');
}

/* ───────────────────────── Push ───────────────────────── */

export async function pushStatus(): Promise<'unsupported' | 'denied' | 'off' | 'on'> {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  if (isDemo()) return demoStore.pushOn() && Notification.permission === 'granted' ? 'on' : 'off';
  if (!publicEnv.vapidPublicKey) return 'unsupported';
  return (await currentPushSubscription()) ? 'on' : 'off';
}

export async function enablePush(): Promise<void> {
  if (!pushSupported()) throw new Error('This browser does not support push notifications.');
  const reg = await registerServiceWorker();
  const perm = await requestPermission();
  if (perm !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in the browser settings.');
  if (isDemo()) {
    demoStore.setPushOn(true);
    return;
  }
  if (!publicEnv.vapidPublicKey) throw new Error('Push is not configured on the server (NEXT_PUBLIC_VAPID_PUBLIC_KEY missing).');
  if (!reg) throw new Error('Service worker could not be registered.');
  await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(publicEnv.vapidPublicKey) }));
  await jsonFetch('/api/push/subscribe', { method: 'POST', body: JSON.stringify({ subscription: sub.toJSON(), ua: navigator.userAgent }) });
}

export async function disablePush(): Promise<void> {
  if (isDemo()) {
    demoStore.setPushOn(false);
    return;
  }
  const sub = await currentPushSubscription();
  if (!sub) return;
  await jsonFetch('/api/push/unsubscribe', { method: 'POST', body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => undefined);
  await sub.unsubscribe();
}

export async function sendTestPush(): Promise<void> {
  if (isDemo()) {
    const reg = await registerServiceWorker();
    if (typeof Notification === 'undefined' || Notification.permission !== 'granted') throw new Error('Enable notifications first.');
    await reg?.showNotification('Killzone test', { body: 'Notifications are working (demo mode, local only).', tag: 'kz-test', data: { url: '/desk' } });
    return;
  }
  await jsonFetch('/api/push/test', { method: 'POST', body: '{}' });
}

/* ───────────────────────── util ───────────────────────── */

export function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}
