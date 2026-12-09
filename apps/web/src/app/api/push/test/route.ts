import { NextResponse } from 'next/server';
import { requireUser, HttpError } from '@/server/supabase';
import { errorResponse } from '@/server/http';
import { pushConfigured, pushToUser } from '@/server/push';

export const runtime = 'nodejs';

export async function POST() {
  try {
    const { user, client } = await requireUser();
    if (!pushConfigured()) throw new HttpError(503, 'Push is not configured (VAPID keys missing)');
    const r = await pushToUser(client, user.id, [{ title: 'Killzone test', body: 'Push notifications are working.', tag: 'kz-test', url: '/desk', kind: 'system', t: Date.now() }]);
    if (!r.sent) throw new HttpError(404, r.removed ? 'Subscription expired. Turn push off and on again.' : 'No push subscription for this account. Enable push first.');
    return NextResponse.json({ ok: true, ...r });
  } catch (e) {
    return errorResponse(e);
  }
}
