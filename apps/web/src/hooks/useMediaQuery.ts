'use client';
import { useSyncExternalStore } from 'react';

/** SSR-safe media query. Returns `fallback` on the server. */
export function useMediaQuery(q: string, fallback = false): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(q);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(q).matches,
    () => fallback,
  );
}

/** ≥ 1024px: desktop layout (rail + right panels). */
export const useIsDesktop = () => useMediaQuery('(min-width: 1024px)', true);
/** < 640px: phone. */
export const useIsPhone = () => useMediaQuery('(max-width: 639px)', false);
