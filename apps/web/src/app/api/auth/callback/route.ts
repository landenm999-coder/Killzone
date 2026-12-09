import { NextResponse, type NextRequest } from 'next/server';
import type { EmailOtpType } from '@supabase/supabase-js';
import { supabaseServer } from '@/server/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Magic-link landing: exchanges the PKCE code (or token_hash) for a session cookie, then redirects. */
export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const nextParam = url.searchParams.get('next') ?? '/desk';
  const next = nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/desk';
  const fail = (msg: string) => NextResponse.redirect(new URL(`/sign-in?error=${encodeURIComponent(msg)}`, url.origin));
  try {
    const client = await supabaseServer();
    const code = url.searchParams.get('code');
    const tokenHash = url.searchParams.get('token_hash');
    const type = url.searchParams.get('type') as EmailOtpType | null;
    if (code) {
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (error) return fail(error.message);
    } else if (tokenHash && type) {
      const { error } = await client.auth.verifyOtp({ token_hash: tokenHash, type });
      if (error) return fail(error.message);
    } else {
      return fail('The sign-in link is missing its code. Request a new link.');
    }
    return NextResponse.redirect(new URL(next, url.origin));
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'Sign-in failed');
  }
}
