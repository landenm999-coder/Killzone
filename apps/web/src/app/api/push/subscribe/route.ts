import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireUser } from '@/server/supabase';
import { errorResponse } from '@/server/http';

export const runtime = 'nodejs';

const Body = z.object({
  subscription: z.object({
    endpoint: z.string().url().max(2000),
    expirationTime: z.number().nullable().optional(),
    keys: z.object({ p256dh: z.string().min(10).max(200), auth: z.string().min(8).max(100) }),
  }),
  ua: z.string().max(500).optional(),
});

export async function POST(req: NextRequest) {
  try {
    const body = Body.parse(await req.json());
    const { user, client } = await requireUser();
    const { error } = await client.from('push_subscriptions').upsert(
      { user_id: user.id, endpoint: body.subscription.endpoint, keys: body.subscription.keys, ua: body.ua ?? null },
      { onConflict: 'endpoint' },
    );
    if (error) throw new Error(`save subscription: ${error.message}`);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
