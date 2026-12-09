'use client';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from './cn';
import { Icon, type IconName } from './icons';
import { Kbd } from './Badge';

export type MenuItem =
  | {
      kind?: 'item';
      label: ReactNode;
      onSelect: () => void;
      icon?: IconName;
      shortcut?: string;
      danger?: boolean;
      disabled?: boolean;
      /** Checkmark for toggle/radio items. */
      checked?: boolean;
    }
  | { kind: 'separator' }
  | { kind: 'label'; label: ReactNode };

export interface MenuProps {
  /** Trigger button; receives props for a11y + toggling. */
  trigger: (p: {
    ref: (el: HTMLButtonElement | null) => void;
    onClick: () => void;
    onKeyDown: (e: KeyboardEvent) => void;
    'aria-haspopup': 'menu';
    'aria-expanded': boolean;
    'aria-controls': string;
  }) => ReactElement;
  items: MenuItem[];
  align?: 'start' | 'end';
  /** Min width in px. */
  width?: number;
}

/** Dropdown menu with roving focus (arrows, Home/End, Enter, Escape). */
export function Menu({ trigger, items, align = 'start', width = 180 }: MenuProps) {
  const id = useId();
  const btn = useRef<HTMLButtonElement | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [active, setActive] = useState(0);
  const actionable = items
    .map((it, i) => ({ it, i }))
    .filter(({ it }) => (it.kind ?? 'item') === 'item' && !(it as { disabled?: boolean }).disabled);

  const close = useCallback((refocus = true) => {
    setOpen(false);
    setPos(null);
    if (refocus) btn.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!open || !btn.current || !menu.current) return;
    const r = btn.current.getBoundingClientRect();
    const m = menu.current.getBoundingClientRect();
    let x = align === 'end' ? r.right - m.width : r.left;
    let y = r.bottom + 4;
    if (y + m.height > window.innerHeight - 8) y = Math.max(8, r.top - m.height - 4);
    x = Math.max(8, Math.min(x, window.innerWidth - m.width - 8));
    setPos({ x, y });
  }, [open, align]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (menu.current?.contains(t) || btn.current?.contains(t)) return;
      close(false);
    };
    const onScroll = () => close(false);
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open, close]);

  useEffect(() => {
    if (open && pos) menu.current?.querySelector<HTMLElement>(`[data-idx="${active}"]`)?.focus();
  }, [open, pos, active]);

  const openAt = (first: boolean) => {
    setActive(first ? 0 : Math.max(0, actionable.length - 1));
    setOpen(true);
  };

  const onMenuKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (a + 1) % actionable.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (a - 1 + actionable.length) % actionable.length);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(actionable.length - 1);
    } else if (e.key === 'Tab') {
      close(false);
    }
  };

  const t = trigger({
    ref: (el) => {
      btn.current = el;
    },
    onClick: () => (open ? close(false) : openAt(true)),
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        openAt(true);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        openAt(false);
      }
    },
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-controls': id,
  });

  return (
    <>
      {t}
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={menu}
              id={id}
              role="menu"
              onKeyDown={onMenuKey}
              style={{ left: pos?.x ?? -9999, top: pos?.y ?? -9999, minWidth: width }}
              className={cn('fixed z-[80] rounded-panel bg-raised p-1 shadow-pop', pos ? 'animate-in-slide' : 'opacity-0')}
            >
              {items.map((it, i) => {
                if (it.kind === 'separator') return <div key={i} role="separator" className="-mx-1 my-1 h-px bg-line" />;
                if (it.kind === 'label')
                  return (
                    <div key={i} className="label-caps px-2 pb-1 pt-1.5">
                      {it.label}
                    </div>
                  );
                const ai = actionable.findIndex((a) => a.i === i);
                return (
                  <button
                    key={i}
                    type="button"
                    role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
                    aria-checked={it.checked}
                    data-idx={ai >= 0 ? ai : undefined}
                    tabIndex={-1}
                    disabled={it.disabled}
                    onMouseEnter={() => ai >= 0 && setActive(ai)}
                    onClick={() => {
                      close();
                      it.onSelect();
                    }}
                    className={cn(
                      'flex h-7 w-full items-center gap-2 rounded-[3px] px-2 text-left text-13 outline-none',
                      'focus:bg-hover disabled:opacity-40',
                      it.danger ? 'text-bear' : 'text-text',
                    )}
                  >
                    {it.checked !== undefined ? (
                      <Icon name="check" size={14} className={it.checked ? 'opacity-100' : 'opacity-0'} />
                    ) : it.icon ? (
                      <Icon name={it.icon} size={14} className={it.danger ? '' : 'text-muted'} />
                    ) : null}
                    <span className="flex-1 truncate">{it.label}</span>
                    {it.shortcut ? <Kbd>{it.shortcut}</Kbd> : null}
                  </button>
                );
              })}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
