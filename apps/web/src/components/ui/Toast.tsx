'use client';
import { useEffect, useSyncExternalStore } from 'react';
import { cn } from './cn';
import { IconButton } from './Button';
import { Icon, type IconName } from './icons';

export interface ToastInput {
  title: string;
  body?: string;
  tone?: 'neutral' | 'bull' | 'bear' | 'warn';
  /** Action button, e.g. Undo. */
  action?: { label: string; onClick: () => void };
  /** ms; 0 = sticky. Default 4000 (6000 with an action). */
  duration?: number;
  icon?: IconName;
}

interface ToastItem extends ToastInput {
  id: number;
}

let items: ToastItem[] = [];
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

/** Show a toast from anywhere (no hook needed). Returns a dismiss function. */
export function toast(t: ToastInput | string): () => void {
  const input = typeof t === 'string' ? { title: t } : t;
  const id = ++seq;
  items = [...items.slice(-3), { ...input, id }];
  emit();
  return () => dismissToast(id);
}

export function dismissToast(id: number) {
  items = items.filter((t) => t.id !== id);
  emit();
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const snap = () => items;
const EMPTY: ToastItem[] = [];
const serverSnap = (): ToastItem[] => EMPTY;

export function useToast() {
  return toast;
}

const toneIcon: Record<NonNullable<ToastInput['tone']>, { icon: IconName; cls: string }> = {
  neutral: { icon: 'info', cls: 'text-muted' },
  bull: { icon: 'check', cls: 'text-bull' },
  bear: { icon: 'alert', cls: 'text-bear' },
  warn: { icon: 'alert', cls: 'text-warn' },
};

function ToastRow({ t }: { t: ToastItem }) {
  const d = t.duration ?? (t.action ? 6000 : 4000);
  useEffect(() => {
    if (!d) return;
    const h = setTimeout(() => dismissToast(t.id), d);
    return () => clearTimeout(h);
  }, [t.id, d]);
  const ti = toneIcon[t.tone ?? 'neutral'];
  return (
    <div
      role={t.tone === 'bear' ? 'alert' : 'status'}
      className="pointer-events-auto flex w-full items-start gap-2.5 rounded-panel bg-raised py-2.5 pl-3 pr-1.5 shadow-pop animate-in-up sm:w-[360px]"
    >
      <Icon name={t.icon ?? ti.icon} size={16} className={cn('mt-px shrink-0', ti.cls)} />
      <div className="min-w-0 flex-1">
        <p className="text-13 font-medium">{t.title}</p>
        {t.body ? <p className="mt-0.5 text-12 text-muted">{t.body}</p> : null}
      </div>
      {t.action ? (
        <button
          type="button"
          onClick={() => {
            t.action!.onClick();
            dismissToast(t.id);
          }}
          className="h-6 shrink-0 rounded-ctl px-2 text-12 font-medium text-accent hover:bg-hover"
        >
          {t.action.label}
        </button>
      ) : null}
      <IconButton icon="x" label="Dismiss" size="sm" onClick={() => dismissToast(t.id)} />
    </div>
  );
}

/** Mount once in the app shell. Bottom-right on desktop, above the tab bar on mobile. */
export function Toaster() {
  const list = useSyncExternalStore(subscribe, snap, serverSnap);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed inset-x-3 bottom-[calc(64px+env(safe-area-inset-bottom))] z-[95] flex flex-col items-end gap-2 sm:inset-x-auto sm:bottom-4 sm:right-4"
    >
      {list.map((t) => (
        <ToastRow key={t.id} t={t} />
      ))}
    </div>
  );
}
