'use client';
import { useCallback, useSyncExternalStore } from 'react';

export type ThemePref = 'dark' | 'light' | 'system';
const KEY = 'kz-theme';
const listeners = new Set<() => void>();

function read(): ThemePref {
  if (typeof document === 'undefined') return 'dark';
  const v = document.documentElement.getAttribute('data-theme');
  return v === 'light' || v === 'system' ? v : 'dark';
}

function subscribe(l: () => void) {
  listeners.add(l);
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  mq.addEventListener('change', l);
  return () => {
    listeners.delete(l);
    mq.removeEventListener('change', l);
  };
}

/** Resolved theme actually on screen. */
export function resolvedTheme(pref: ThemePref = read()): 'dark' | 'light' {
  if (pref !== 'system') return pref;
  return typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

export function setTheme(t: ThemePref) {
  document.documentElement.setAttribute('data-theme', t);
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
}

/** Theme preference + resolved theme. Changing it updates <html data-theme> and localStorage. */
export function useTheme() {
  const pref = useSyncExternalStore(subscribe, read, () => 'dark' as ThemePref);
  const resolved = useSyncExternalStore(
    subscribe,
    () => resolvedTheme(read()),
    () => 'dark' as const,
  );
  const set = useCallback((t: ThemePref) => setTheme(t), []);
  return { theme: pref, resolved, setTheme: set };
}
