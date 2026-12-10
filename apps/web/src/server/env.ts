/**
 * Server-only environment. Never import this from client components (it reads secrets).
 */
import { DEFAULT_SUPABASE_URL, DEFAULT_SUPABASE_PUBLISHABLE_KEY } from '@/lib/env';

export const serverEnv = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL || DEFAULT_SUPABASE_URL,
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
  /** Service role / secret key: bypasses RLS. Scanner and bar storage only. */
  serviceKey: process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || '',
  scanSecret: process.env.SCAN_SECRET || '',
  vapidPublic: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '',
  vapidPrivate: process.env.VAPID_PRIVATE_KEY || '',
  vapidSubject: process.env.VAPID_SUBJECT || 'https://github.com/landenm999-coder/killzone',
  /** Days of 1m history the scanner feeds the engine (levels need ~2 weeks; Yahoo 1m allows ≤30 days). */
  scanLookbackDays: clampInt(process.env.SCAN_LOOKBACK_DAYS, 10, 3, 28),
  forceDemo: process.env.NEXT_PUBLIC_DEMO === '1' || process.env.NEXT_PUBLIC_DEMO === 'true',
};

function clampInt(v: string | undefined, d: number, min: number, max: number): number {
  const n = Number.parseInt(v ?? '', 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d;
}

export function isDemoServer(): boolean {
  return serverEnv.forceDemo || !serverEnv.supabaseUrl || !serverEnv.supabaseAnonKey;
}

export const configStatus = () => ({
  supabase: !!serverEnv.supabaseUrl && !!serverEnv.supabaseAnonKey,
  serviceRole: !!serverEnv.serviceKey,
  vapid: true, // generated and stored in the database on first use
  scanSecret: true, // lives only in the database; pg_cron relays it
});
