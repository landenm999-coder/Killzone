/**
 * Public (client-safe) environment. Only NEXT_PUBLIC_* values live here.
 * Next inlines process.env.NEXT_PUBLIC_* at build time, so each must be referenced literally.
 */
/** The owner's Supabase project. Both values are public by design (shipped to every browser; RLS protects data). */
export const DEFAULT_SUPABASE_URL = 'https://npbqvehofyurbaaflaqm.supabase.co';
export const DEFAULT_SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_QOnZaUXsyFQo5c0S_45Mag_XsnUDuOd';

export const publicEnv = {
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL,
  supabaseAnonKey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || DEFAULT_SUPABASE_PUBLISHABLE_KEY,
  vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || '',
  /** Optional default Finnhub key (the per-user key in settings wins). Finnhub free keys are meant for client use. */
  finnhubKey: process.env.NEXT_PUBLIC_FINNHUB_KEY || '',
  /** Force demo mode even when Supabase is configured. */
  forceDemo: process.env.NEXT_PUBLIC_DEMO === '1' || process.env.NEXT_PUBLIC_DEMO === 'true',
};

/** Demo mode: no Supabase configured (or forced). Everything runs locally on fixtures + localStorage. */
export function isDemoEnv(): boolean {
  return publicEnv.forceDemo || !publicEnv.supabaseUrl || !publicEnv.supabaseAnonKey;
}
