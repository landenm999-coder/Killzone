'use client';
import { useEffect } from 'react';

/** Registers /sw.js once on load (offline shell + push). Mount once in the root layout: <ServiceWorkerRegistrar />. */
export function ServiceWorkerRegistrar() {
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    if (process.env.NODE_ENV !== 'production' && !process.env.NEXT_PUBLIC_SW_DEV) return; // avoid stale caches while developing
    navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch((e) => console.warn('[killzone] service worker registration failed', e));
  }, []);
  return null;
}
