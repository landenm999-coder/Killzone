import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { requireUser, HttpError } from '@/server/supabase';
import { errorResponse } from '@/server/http';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const Query = z.object({ path: z.string().min(3).max(300).regex(/^[0-9a-f-]{36}\/[A-Za-z0-9._-]+$/, 'bad path') });

/** Redirects to a short-lived signed URL for one of the signed-in user's screenshots. */
export async function GET(req: NextRequest) {
  try {
    const { path } = Query.parse(Object.fromEntries(req.nextUrl.searchParams));
    const { user, client } = await requireUser();
    if (!path.startsWith(`${user.id}/`)) throw new HttpError(403, 'Forbidden');
    const { data, error } = await client.storage.from('screenshots').createSignedUrl(path, 3600);
    if (error || !data) throw new HttpError(404, 'Screenshot not found');
    return NextResponse.redirect(data.signedUrl, { status: 302, headers: { 'cache-control': 'private, max-age=3000' } });
  } catch (e) {
    return errorResponse(e);
  }
}
