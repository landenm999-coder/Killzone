'use client';
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { cn } from './cn';
import { Icon, type IconName } from './icons';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Leading icon. */
  icon?: IconName;
  /** Trailing icon (e.g. chevron-down for a menu trigger). */
  iconRight?: IconName;
  loading?: boolean;
  /** Keyboard hint rendered at the right edge, e.g. "N". */
  shortcut?: string;
  block?: boolean;
}

const base =
  'inline-flex select-none items-center justify-center gap-1.5 whitespace-nowrap rounded-ctl font-medium ' +
  'transition-[background-color,border-color,color,opacity] duration-[var(--dur)] ease-out ' +
  'disabled:pointer-events-none disabled:opacity-45';

export const buttonVariants: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent hover:opacity-90 active:opacity-80',
  secondary: 'bg-raised text-text border border-line hover:border-line-strong active:bg-press',
  ghost: 'text-muted hover:text-text hover:bg-hover active:bg-press',
  danger: 'text-bear border border-line hover:border-bear hover:bg-bear-soft',
};

export const buttonSizes: Record<ButtonSize, string> = {
  sm: 'h-6 px-2 text-12',
  md: 'h-7 px-2.5 text-13',
  lg: 'h-9 px-3.5 text-13',
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'secondary', size = 'md', icon, iconRight, loading, shortcut, block, className, children, disabled, type = 'button', ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cn(base, buttonVariants[variant], buttonSizes[size], block && 'w-full', className)}
      {...rest}
    >
      {loading ? <Spinner /> : icon ? <Icon name={icon} size={size === 'sm' ? 14 : 16} /> : null}
      {children}
      {iconRight ? <Icon name={iconRight} size={14} className="-mr-0.5 opacity-70" /> : null}
      {shortcut ? (
        <kbd className="num ml-1 rounded-[3px] border border-current/25 px-1 text-11 leading-4 opacity-60">{shortcut}</kbd>
      ) : null}
    </button>
  );
});

export interface IconButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  icon: IconName;
  /** Required: used as aria-label and tooltip text. */
  label: string;
  size?: ButtonSize;
  variant?: Exclude<ButtonVariant, 'primary'>;
  /** Pressed / selected state (toggles). */
  active?: boolean;
  /** Small count bubble (e.g. unread alerts). Hidden when 0. */
  badge?: number;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { icon, label, size = 'md', variant = 'ghost', active, badge, className, type = 'button', ...rest },
  ref,
) {
  const dim = size === 'sm' ? 'h-6 w-6' : size === 'lg' ? 'h-9 w-9' : 'h-7 w-7';
  return (
    <button
      ref={ref}
      type={type}
      aria-label={label}
      title={label}
      aria-pressed={active === undefined ? undefined : active}
      className={cn(
        base,
        'relative shrink-0 px-0',
        dim,
        buttonVariants[variant],
        active && 'bg-press text-text',
        className,
      )}
      {...rest}
    >
      <Icon name={icon} size={size === 'sm' ? 14 : 16} />
      {badge ? (
        <span className="num absolute -right-0.5 -top-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-bear px-1 text-[10px] font-semibold leading-none text-on-accent">
          {badge > 99 ? '99+' : badge}
        </span>
      ) : null}
    </button>
  );
});

export function Spinner({ size = 14, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      className={cn('animate-spin', className)}
      aria-hidden
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
    >
      <circle cx="8" cy="8" r="6" opacity={0.25} />
      <path d="M14 8a6 6 0 0 0-6-6" strokeLinecap="round" />
    </svg>
  );
}

/** Wraps children in a slot-like row with consistent gap; useful for toolbars. */
export function ButtonGroup({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex items-center gap-1', className)}>{children}</div>;
}
