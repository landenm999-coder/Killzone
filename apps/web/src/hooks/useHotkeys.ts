'use client';
import { useEffect, useRef } from 'react';

export type HotkeyMap = Record<string, (e: KeyboardEvent) => void>;

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable;
}

/**
 * Global single-key and two-key-sequence shortcuts, ignored while typing or
 * when a modal is open. Keys: "n", "1", "/", "?", "g d" (sequence, 1s window).
 */
export function useHotkeys(map: HotkeyMap, enabled = true) {
  const ref = useRef(map);
  ref.current = map;
  useEffect(() => {
    if (!enabled) return;
    let pending: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
      if (isTyping(e.target)) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (pending) {
        const seq = `${pending} ${k}`;
        pending = null;
        if (timer) clearTimeout(timer);
        const fn = ref.current[seq];
        if (fn) {
          e.preventDefault();
          fn(e);
        }
        return;
      }
      if (Object.keys(ref.current).some((s) => s.startsWith(`${k} `))) {
        pending = k;
        timer = setTimeout(() => (pending = null), 1000);
        return;
      }
      const fn = ref.current[k];
      if (fn) {
        e.preventDefault();
        fn(e);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (timer) clearTimeout(timer);
    };
  }, [enabled]);
}
