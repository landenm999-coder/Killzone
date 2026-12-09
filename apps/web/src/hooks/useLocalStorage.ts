'use client';
import { useCallback, useEffect, useState } from 'react';

/** JSON state persisted to localStorage (UI prefs only — data goes through @/lib/api). */
export function useLocalStorage<T>(key: string, initial: T): [T, (v: T | ((p: T) => T)) => void] {
  const [v, setV] = useState<T>(initial);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw != null) setV(JSON.parse(raw) as T);
    } catch {
      /* ignore */
    }
  }, [key]);
  const set = useCallback(
    (nv: T | ((p: T) => T)) => {
      setV((p) => {
        const next = typeof nv === 'function' ? (nv as (p: T) => T)(p) : nv;
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* ignore */
        }
        return next;
      });
    },
    [key],
  );
  return [v, set];
}
