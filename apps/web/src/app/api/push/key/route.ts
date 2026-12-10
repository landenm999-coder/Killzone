import { NextResponse } from 'next/server';
import { getVapidKeys } from '@/server/push';
import { errorResponse } from '@/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Public VAPID key for PushManager.subscribe (public by definition). */
export async function GET() {
  try {
    const { publicKey } = await getVapidKeys();
    return NextResponse.json({ publicKey }, { headers: { 'cache-control': 'public, max-age=3600' } });
  } catch (e) {
    return errorResponse(e);
  }
}
