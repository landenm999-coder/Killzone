'use client';
/** Browser Supabase client (anon key + user session cookies). Only valid outside demo mode. */
import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { publicEnv } from '../env';

let client: SupabaseClient | null = null;

export function supabaseBrowser(): SupabaseClient {
  if (!publicEnv.supabaseUrl || !publicEnv.supabaseAnonKey) throw new Error('Supabase is not configured (demo mode).');
  if (!client) client = createBrowserClient(publicEnv.supabaseUrl, publicEnv.supabaseAnonKey);
  return client;
}

export async function currentUserId(): Promise<string> {
  const { data, error } = await supabaseBrowser().auth.getUser();
  if (error || !data.user) throw new Error('Not signed in');
  return data.user.id;
}
