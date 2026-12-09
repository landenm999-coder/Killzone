import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireUser } from '@/server/supabase';
import { errorResponse } from '@/server/http';

export const runtime = 'nodejs';

const Body = z.object({ endpoint: z.string().url().max(2000) });

export async function POST(req: NextRequest) {
  try {
    const body = Body.parse(await req.json());
    const { client } = await requireUser();
    const { error } = await client.from('push_subscriptions').delete().eq('endpoint', body.endpoint);
    if (error) throw new Error(`delete subscription: ${error.message}`);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return errorResponse(e);
  }
}
