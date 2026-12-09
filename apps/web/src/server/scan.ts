/**
 * Scanner tick (SPEC §3). Stateless and idempotent:
 *  1. refresh Yahoo 1m tails for NQ=F, ES=F, QQQ, SPY → bars
 *  2. delayed futures + synthetic tail per root
 *  3. re-run the engine from scratch over the window
 *  4. diff against stored setups → upsert setups, insert alerts (unique key → never twice)
 *  5. Web Push for new alerts that pass each user's notification settings
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { EngineSnapshot, QualifiedBar, Root, Setup, UserSettings } from '@kz/core';
import { ACTIVE_STAGES } from '@kz/core';
import { DAY, MINUTE, floorMinute, isFuturesOpen } from '@kz/data';
import { runEngine } from '@/lib/engine-bridge';
import { diffSetups, shouldNotify, type AlertDraft } from '@/lib/alerts-diff';
import { defaultSettings, mergeSettings } from '@/lib/defaults';
import { alertFromRow, settingsPatchFromRow, setupFromRow, setupToRow, type AlertRow, type SettingsRow, type SetupRow } from '@/lib/db';
import { refreshAll, rootBars, type FeedRefresh } from './market';
import { pushConfigured, pushToUser } from './push';
import { serverEnv } from './env';

export interface ScanResult {
  ok: boolean;
  skipped?: string;
  newAlerts: number;
  pushed: number;
  ms: number;
  timings: Record<string, number>;
  feeds?: FeedRefresh[];
  users?: number;
  errors?: string[];
}

const MAX_USERS = 5;

export async function runScan(db: SupabaseClient, opts: { now?: number; force?: boolean } = {}): Promise<ScanResult> {
  const t0 = Date.now();
  const now = opts.now ?? t0;
  const timings: Record<string, number> = {};
  const lap = (k: string, since: number) => (timings[k] = Date.now() - since);
  const errors: string[] = [];

  if (!opts.force && !isFuturesOpen(now) && !isFuturesOpen(now - 15 * MINUTE)) {
    return { ok: true, skipped: 'futures closed', newAlerts: 0, pushed: 0, ms: Date.now() - t0, timings };
  }

  const lookbackMs = serverEnv.scanLookbackDays * DAY;
  let s = Date.now();
  const feeds = await refreshAll(db, now, { lookbackMs });
  lap('fetch', s);
  for (const f of feeds) if (f.error) errors.push(`${f.symbol}: ${f.error}`);

  s = Date.now();
  const asOf = floorMinute(now);
  const from = asOf - lookbackMs;
  const [nq, es] = await Promise.all((['NQ', 'ES'] as Root[]).map((r) => rootBars(db, r, from, asOf, now)));
  const bars: Partial<Record<Root, QualifiedBar[]>> = { NQ: nq.bars, ES: es.bars };
  const realThrough = Math.min(nq.synthetic.lastRealT ?? 0, es.synthetic.lastRealT ?? 0) || null;
  lap('bars', s);

  s = Date.now();
  const { data: settingsRows, error: sErr } = await db.from('settings').select('*').limit(MAX_USERS);
  if (sErr) throw new Error(`load settings: ${sErr.message}`);
  lap('settings', s);

  // Users with identical engine config share one engine run.
  const runs = new Map<string, EngineSnapshot>();
  let newAlerts = 0;
  let pushed = 0;
  let engineMs = 0, diffMs = 0, pushMs = 0;

  for (const row of (settingsRows ?? []) as SettingsRow[]) {
    const userId = row.user_id;
    try {
      const settings: UserSettings = mergeSettings(defaultSettings(), settingsPatchFromRow(row));
      s = Date.now();
      const key = JSON.stringify(settings.engine);
      let snap = runs.get(key);
      if (!snap) {
        snap = runEngine({ bars, config: settings.engine, asOf });
        runs.set(key, snap);
      }
      engineMs += Date.now() - s;

      s = Date.now();
      const prev = await loadPrevSetups(db, userId, from);
      const diff = diffSetups({ prev, next: snap.setups, asOf, realThrough });
      if (diff.upserts.length) {
        const { error } = await db.from('setups').upsert(diff.upserts.map((x) => setupToRow(x, userId)), { onConflict: 'user_id,id' });
        if (error) throw new Error(`upsert setups: ${error.message}`);
      }
      const inserted = await insertAlerts(db, userId, diff.alerts);
      newAlerts += inserted.length;
      diffMs += Date.now() - s;

      s = Date.now();
      if (inserted.length && pushConfigured()) {
        const scoreOf = new Map(diff.alerts.map((a) => [a.key, a.score]));
        const toPush = inserted.filter((a) => shouldNotify({ kind: a.kind, t: a.t, score: scoreOf.get(a.key ?? '') }, settings.notifications, settings.ui.timezone, now));
        if (toPush.length) {
          const r = await pushToUser(db, userId, toPush.map((a) => ({
            title: a.title, body: a.body, tag: a.setupId ?? a.id, url: a.setupId ? `/setups/${a.setupId}` : '/desk', kind: a.kind, t: a.t,
          })));
          pushed += r.sent;
        }
      }
      pushMs += Date.now() - s;
    } catch (e) {
      errors.push(`user ${userId.slice(0, 8)}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  timings.engine = engineMs;
  timings.diff = diffMs;
  timings.push = pushMs;
  const ms = Date.now() - t0;
  console.info(`[killzone scan] ${ms} ms`, JSON.stringify({ timings, newAlerts, pushed, errors: errors.length }));
  return { ok: errors.length === 0, newAlerts, pushed, ms, timings, feeds, users: settingsRows?.length ?? 0, errors: errors.length ? errors : undefined };
}

async function loadPrevSetups(db: SupabaseClient, userId: string, from: number): Promise<Setup[]> {
  const active = `(${ACTIVE_STAGES.join(',')})`;
  const { data, error } = await db.from('setups').select('*').eq('user_id', userId)
    .or(`stage.in.${active},created_at.gte.${new Date(from).toISOString()}`).limit(2000);
  if (error) throw new Error(`load setups: ${error.message}`);
  return ((data ?? []) as SetupRow[]).map(setupFromRow);
}

async function insertAlerts(db: SupabaseClient, userId: string, alerts: AlertDraft[]): Promise<Array<ReturnType<typeof alertFromRow> & { key?: string }>> {
  if (!alerts.length) return [];
  const rows = alerts.map((a) => ({
    user_id: userId, key: a.key, setup_id: a.setupId ?? null, kind: a.kind, title: a.title, body: a.body,
    symbol: a.root ?? null, price: a.price ?? null, quality: a.quality, t: new Date(a.t).toISOString(),
  }));
  // ON CONFLICT DO NOTHING + RETURNING → only rows that are actually new.
  const { data, error } = await db.from('alerts').upsert(rows, { onConflict: 'user_id,key', ignoreDuplicates: true }).select('*');
  if (error) throw new Error(`insert alerts: ${error.message}`);
  return ((data ?? []) as AlertRow[]).map((r) => ({ ...alertFromRow(r), key: r.key ?? undefined }));
}
