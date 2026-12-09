'use client';
import {
  cloneElement,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { cn } from './cn';

export interface TooltipProps {
  content: ReactNode;
  /** Single focusable or hoverable element. Gets aria-describedby. */
  children: ReactElement;
  side?: 'top' | 'bottom' | 'left' | 'right';
  delay?: number;
  /** Wider body for explanatory text (quality badges, checklist items). */
  wide?: boolean;
  className?: string;
  /** Class for the wrapping span (e.g. "flex w-full" to let the trigger stretch). */
  wrapperClassName?: string;
}

/**
 * Hover/focus tooltip rendered in a portal. Short, literal text only;
 * never put interactive content inside (use Menu or a Drawer instead).
 */
export function Tooltip({ content, children, side = 'top', delay = 250, wide, className, wrapperClassName }: TooltipProps) {
  const id = useId();
  const wrap = useRef<HTMLSpanElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const show = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOpen(true), delay);
  }, [delay]);
  const hide = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    setOpen(false);
    setPos(null);
  }, []);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && hide();
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', hide, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', hide, true);
    };
  }, [open, hide]);

  useLayoutEffect(() => {
    if (!open || !wrap.current || !tip.current) return;
    const r = (wrap.current.firstElementChild ?? wrap.current).getBoundingClientRect();
    const t = tip.current.getBoundingClientRect();
    const gap = 6;
    let x = 0;
    let y = 0;
    if (side === 'top' || side === 'bottom') {
      x = r.left + r.width / 2 - t.width / 2;
      y = side === 'top' ? r.top - t.height - gap : r.bottom + gap;
      if (side === 'top' && y < 4) y = r.bottom + gap;
      if (side === 'bottom' && y + t.height > window.innerHeight - 4) y = r.top - t.height - gap;
    } else {
      y = r.top + r.height / 2 - t.height / 2;
      x = side === 'left' ? r.left - t.width - gap : r.right + gap;
    }
    x = Math.max(4, Math.min(x, window.innerWidth - t.width - 4));
    y = Math.max(4, Math.min(y, window.innerHeight - t.height - 4));
    setPos({ x, y });
  }, [open, side]);

  const child = isValidElement<Record<string, unknown>>(children)
    ? cloneElement(children, { 'aria-describedby': open ? id : undefined })
    : children;

  return (
    <span
      ref={wrap}
      className={wrapperClassName ?? 'inline-flex'}
      onPointerEnter={(e) => e.pointerType === 'mouse' && show()}
      onPointerLeave={hide}
      onFocus={show}
      onBlur={hide}
    >
      {child}
      {open && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={tip}
              id={id}
              role="tooltip"
              style={{ left: pos?.x ?? -9999, top: pos?.y ?? -9999 }}
              className={cn(
                'pointer-events-none fixed z-[90] rounded-ctl bg-raised px-2 py-1.5 text-12 leading-[1.45] text-text shadow-pop',
                wide ? 'max-w-72' : 'max-w-56',
                pos ? 'animate-in-fade' : 'opacity-0',
                className,
              )}
            >
              {content}
            </div>,
            document.body,
          )
        : null}
    </span>
  );
}
