/** Server Supabase clients: per-request user client (cookie session) and the service-role admin client. */
import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { serverEnv } from './env';

/** User-scoped client (RLS applies). Works in route handlers and server components. */
export async function supabaseServer(): Promise<SupabaseClient> {
  if (!serverEnv.supabaseUrl || !serverEnv.supabaseAnonKey) throw new HttpError(503, 'Supabase is not configured');
  const store = await cookies();
  return createServerClient(serverEnv.supabaseUrl, serverEnv.supabaseAnonKey, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (list) => {
        try {
          for (const { name, value, options } of list) store.set(name, value, options);
        } catch {
          // Called from a server component: cookies are read-only there; the browser client refreshes the session.
        }
      },
    },
  });
}

let admin: SupabaseClient | null = null;
/** Service-role client. Bypasses RLS — only for the scanner, bar storage and push fan-out. */
export function supabaseAdmin(): SupabaseClient {
  if (!serverEnv.supabaseUrl || !serverEnv.serviceKey) throw new HttpError(503, 'SUPABASE_SERVICE_ROLE_KEY is not configured');
  if (!admin) admin = createClient(serverEnv.supabaseUrl, serverEnv.serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  return admin;
}

export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Signed-in user or 401. */
export async function requireUser(): Promise<{ user: User; client: SupabaseClient }> {
  const client = await supabaseServer();
  const { data, error } = await client.auth.getUser();
  if (error || !data.user) throw new HttpError(401, 'Not signed in');
  return { user: data.user, client };
}

/** Signed-in user or null (for server components / layouts deciding whether to redirect to /sign-in). */
export async function getSessionUser(): Promise<User | null> {
  try {
    const client = await supabaseServer();
    const { data } = await client.auth.getUser();
    return data.user ?? null;
  } catch {
    return null;
  }
}
