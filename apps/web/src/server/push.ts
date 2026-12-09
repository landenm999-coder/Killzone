/** Web Push fan-out (VAPID, `web-push`). */
import { sendNotification, setVapidDetails } from 'web-push';
import type { SupabaseClient } from '@supabase/supabase-js';
import { serverEnv } from './env';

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

let configured = false;
function ensureVapid(): void {
  if (configured) return;
  if (!serverEnv.vapidPublic || !serverEnv.vapidPrivate) throw new Error('VAPID keys are not configured');
  setVapidDetails(serverEnv.vapidSubject, serverEnv.vapidPublic, serverEnv.vapidPrivate);
  configured = true;
}

export function pushConfigured(): boolean {
  return !!serverEnv.vapidPublic && !!serverEnv.vapidPrivate;
}

/**
 * Send to every subscription of a user. Gone subscriptions (404/410) are deleted.
 * `db` must be able to read/delete that user's rows (admin client, or the user's own client).
 */
export async function pushToUser(db: SupabaseClient, userId: string, payloads: PushPayload[]): Promise<{ sent: number; failed: number; removed: number }> {
  if (!payloads.length) return { sent: 0, failed: 0, removed: 0 };
  ensureVapid();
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
