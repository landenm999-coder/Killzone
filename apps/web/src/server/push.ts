/** Web Push fan-out (VAPID, `web-push`). */
import { generateVAPIDKeys, sendNotification, setVapidDetails } from 'web-push';
import type { SupabaseClient } from '@supabase/supabase-js';
import { serverEnv } from './env';
import { supabaseAdmin } from './supabase';

export interface PushPayload {
  title: string;
  body: string;
  /** Collapses repeated notifications for the same setup. */
  tag?: string;
  url?: string;
  kind?: string;
  t?: number;
}

interface SubRow { id: string; endpoint: string; keys: { p256dh: string; auth: string } }

/**
 * VAPID keys: env vars if set, otherwise generated once and kept in the database (private schema,
 * service role only), so no secret ever has to be copied by hand.
 */
let vapid: { publicKey: string; privateKey: string } | null = null;
export async function getVapidKeys(): Promise<{ publicKey: string; privateKey: string }> {
  if (vapid) return vapid;
  if (serverEnv.vapidPublic && serverEnv.vapidPrivate) return (vapid = { publicKey: serverEnv.vapidPublic, privateKey: serverEnv.vapidPrivate });
  const db = supabaseAdmin();
  const read = async () => {
    const { data, error } = await db.rpc('kz_get_config', { p_keys: ['vapid_public', 'vapid_private'] });
    if (error) throw new Error(`read VAPID keys: ${error.message}`);
    const m = (data ?? {}) as Record<string, string>;
    return m.vapid_public && m.vapid_private ? { publicKey: m.vapid_public, privateKey: m.vapid_private } : null;
  };
  let keys = await read();
  if (!keys) {
    const k = generateVAPIDKeys();
    const { error } = await db.rpc('kz_init_config', { p_values: { vapid_public: k.publicKey, vapid_private: k.privateKey } });
    if (error) throw new Error(`store VAPID keys: ${error.message}`);
    keys = await read(); // another instance may have won the race; use whatever is stored
  }
  if (!keys) throw new Error('VAPID keys unavailable');
  return (vapid = keys);
}

let configured = false;
async function ensureVapid(): Promise<void> {
  if (configured) return;
  const k = await getVapidKeys();
  setVapidDetails(serverEnv.vapidSubject, k.publicKey, k.privateKey);
  configured = true;
}

export function pushConfigured(): boolean {
  return !!serverEnv.serviceKey || (!!serverEnv.vapidPublic && !!serverEnv.vapidPrivate);
}

/**
 * Send to every subscription of a user. Gone subscriptions (404/410) are deleted.
 * `db` must be able to read/delete that user's rows (admin client, or the user's own client).
 */
export async function pushToUser(db: SupabaseClient, userId: string, payloads: PushPayload[]): Promise<{ sent: number; failed: number; removed: number }> {
  if (!payloads.length) return { sent: 0, failed: 0, removed: 0 };
  await ensureVapid();
  const { data, error } = await db.from('push_subscriptions').select('id,endpoint,keys').eq('user_id', userId);
  if (error) throw new Error(`load push subscriptions: ${error.message}`);
  const subs = (data ?? []) as SubRow[];
  let sent = 0, failed = 0;
  const gone: string[] = [];
  await Promise.all(subs.flatMap((s) => payloads.map(async (p) => {
    try {
      await sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(p), { TTL: 300, urgency: 'high', timeout: 4000 });
      sent++;
    } catch (e) {
      const code = (e as { statusCode?: number }).statusCode;
      if (code === 404 || code === 410) gone.push(s.id);
      else console.warn('[killzone push] send failed', code, (e as Error).message);
      failed++;
    }
  })));
  if (gone.length) await db.from('push_subscriptions').delete().in('id', [...new Set(gone)]);
  return { sent, failed, removed: new Set(gone).size };
}
