'use client';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useFocusTrap, useScrollLock } from '@/hooks/useFocusTrap';
import { cn } from './cn';
import { IconButton } from './Button';

function usePortalReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready;
}

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** One-line context under the title. */
  description?: ReactNode;
  children: ReactNode;
  /** Right-aligned action row (Cancel / Save). */
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** Prevent closing by scrim click (forms with unsaved input). */
  dismissible?: boolean;
  className?: string;
}

/**
 * Modal dialog: focus trapped, Escape closes, focus returns to the trigger.
 * Full-screen sheet on mobile. Put `data-autofocus` on the field that should get focus.
 */
export function Dialog({ open, onClose, title, description, children, footer, size = 'md', dismissible = true, className }: DialogProps) {
  const ready = usePortalReady();
  const ref = useRef<HTMLDivElement>(null);
  const tid = useId();
  const did = useId();
  useFocusTrap(ref, open, onClose);
  useScrollLock(open);
  if (!open || !ready) return null;
  const w = size === 'sm' ? 'sm:max-w-[400px]' : size === 'lg' ? 'sm:max-w-[760px]' : 'sm:max-w-[560px]';
  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-end justify-center sm:items-center sm:p-6">
      <div className="absolute inset-0 animate-in-fade bg-[var(--scrim)]" onClick={dismissible ? onClose : undefined} aria-hidden />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tid}
        aria-describedby={description ? did : undefined}
        tabIndex={-1}
        className={cn(
          'relative flex max-h-[92dvh] w-full flex-col bg-panel shadow-pop',
          'rounded-t-panel animate-in-up sm:rounded-panel sm:animate-in-slide',
          w,
          className,
        )}
      >
        <header className="flex shrink-0 items-start gap-3 px-4 pb-3 pt-3.5 hairline-b">
          <div className="min-w-0 flex-1">
            <h2 id={tid} className="text-15 font-semibold">
              {title}
            </h2>
            {description ? (
              <p id={did} className="mt-0.5 text-12 text-muted">
                {description}
              </p>
            ) : null}
          </div>
          <IconButton icon="x" label="Close" onClick={onClose} className="-mr-1.5 -mt-0.5" />
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">{children}</div>
        {footer ? (
          <footer className="safe-b flex shrink-0 items-center justify-end gap-2 px-4 py-2.5 hairline-t">{footer}</footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

export interface DrawerProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  /** Small text/badges next to the title. */
  meta?: ReactNode;
  /** Header actions left of the close button (prev/next, edit). */
  actions?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /**
   * right: side panel. bottom: sheet. auto (default): right on ≥640px, bottom sheet on phones.
   */
  side?: 'right' | 'bottom' | 'auto';
  /** Width of the right panel. */
  width?: number;
  className?: string;
}

/** Detail panel (trade detail, setup detail) or mobile bottom sheet ("More"). Focus trapped. */
export function Drawer({ open, onClose, title, meta, actions, children, footer, side = 'auto', width = 440, className }: DrawerProps) {
  const ready = usePortalReady();
  const ref = useRef<HTMLDivElement>(null);
  const tid = useId();
  useFocusTrap(ref, open, onClose);
  useScrollLock(open);
  if (!open || !ready) return null;
  const right = 'inset-y-0 right-0 h-full border-l border-line animate-in-right';
  const bottom = 'inset-x-0 bottom-0 max-h-[88dvh] rounded-t-panel animate-in-up';
  const pos =
    side === 'right'
      ? right
      : side === 'bottom'
        ? bottom
        : cn('max-sm:inset-x-0 max-sm:bottom-0 max-sm:max-h-[88dvh] max-sm:rounded-t-panel max-sm:animate-in-up', 'sm:inset-y-0 sm:right-0 sm:h-full sm:border-l sm:border-line sm:animate-in-right');
  const isBottom = side === 'bottom';
  return createPortal(
    <div className="fixed inset-0 z-[60]">
      <div className="absolute inset-0 animate-in-fade bg-[var(--scrim)]" onClick={onClose} aria-hidden />
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={tid}
        tabIndex={-1}
        style={{ ['--dw' as string]: `${width}px` }}
        className={cn(
          'absolute flex w-full flex-col bg-panel shadow-pop',
          !isBottom && 'sm:w-[var(--dw)] sm:max-w-[92vw]',
          pos,
          className,
        )}
      >
        {side !== 'right' ? (
          <div aria-hidden className={cn('mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-line-strong', side === 'auto' && 'sm:hidden')} />
        ) : null}
        <header className="flex h-12 shrink-0 items-center gap-2 px-4 hairline-b">
          <h2 id={tid} className="truncate text-15 font-semibold">
            {title}
          </h2>
          {meta ? <div className="flex min-w-0 items-center gap-1.5">{meta}</div> : null}
          <div className="ml-auto flex shrink-0 items-center gap-1">
            {actions}
            <IconButton icon="x" label="Close" onClick={onClose} className="-mr-1.5" />
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer ? <footer className="safe-b flex shrink-0 items-center gap-2 px-4 py-2.5 hairline-t">{footer}</footer> : null}
      </div>
    </div>,
    document.body,
  );
}
