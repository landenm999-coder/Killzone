import { NextResponse, type NextRequest } from 'next/server';
import { supabaseServer } from '@/server/supabase';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const client = await supabaseServer();
    await client.auth.signOut();
  } catch { /* already signed out / demo */ }
  return NextResponse.redirect(new URL('/sign-in', req.nextUrl.origin), { status: 303 });
}
