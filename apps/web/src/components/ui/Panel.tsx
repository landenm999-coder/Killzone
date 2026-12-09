'use client';
import type { ReactNode } from 'react';
import { cn } from './cn';
import { Button } from './Button';
import { Icon, type IconName } from './icons';
import { Tooltip } from './Tooltip';

/* ───────────── Panel ───────────── */

export interface PanelProps {
  /** Header title, sentence case, short. Omit for a headerless region. */
  title?: ReactNode;
  /** Small muted text or count after the title. */
  meta?: ReactNode;
  /** Right side of the header (buttons, segmented, badges). */
  actions?: ReactNode;
  children: ReactNode;
  /** Remove body padding (tables, lists, charts that run edge-to-edge). */
  flush?: boolean;
  /** Region styling: `bare` = no background (inside a column split by hairlines), `boxed` = panel bg + border + 6px radius. */
  variant?: 'bare' | 'boxed';
  className?: string;
  bodyClassName?: string;
  /** Collapsible header (rail panels on desktop). */
  id?: string;
  as?: 'section' | 'div' | 'aside';
}

/**
 * The basic region: a 36px header with a hairline under it, then a body.
 * Default is `bare` — regions sit next to each other separated by hairlines,
 * not floating cards. Use `boxed` only for a standalone block on a plain page.
 */
export function Panel({
  title,
  meta,
  actions,
  children,
  flush,
  variant = 'bare',
  className,
  bodyClassName,
  id,
  as: Tag = 'section',
}: PanelProps) {
  const headingId = id ? `${id}-h` : undefined;
  return (
    <Tag
      id={id}
      aria-labelledby={title && headingId ? headingId : undefined}
      className={cn(
        'flex min-w-0 flex-col',
        variant === 'boxed' && 'rounded-panel border border-line bg-panel',
        className,
      )}
    >
      {title || actions ? (
        <header className="flex h-9 shrink-0 items-center gap-2 px-3 hairline-b">
          {title ? (
            <h2 id={headingId} className="truncate text-12 font-semibold text-text">
              {title}
            </h2>
          ) : null}
          {meta ? <span className="num truncate text-11 text-faint">{meta}</span> : null}
          {actions ? <div className="ml-auto flex shrink-0 items-center gap-1">{actions}</div> : null}
        </header>
      ) : null}
      <div className={cn('min-h-0 flex-1', !flush && 'p-3', bodyClassName)}>{children}</div>
    </Tag>
  );
}

/* ───────────── Stat ───────────── */

export interface StatProps {
  label: ReactNode;
  value: ReactNode;
  /** Secondary line under the value (delta, count, comparison). */
  sub?: ReactNode;
  /** Colour the value. */
  tone?: 'bull' | 'bear' | 'warn' | 'muted';
  size?: 'sm' | 'md' | 'lg';
  /** Explanatory tooltip on the label. */
  help?: string;
  className?: string;
  align?: 'left' | 'right';
}

/** Labelled KPI. Put several in a row separated by hairlines (StatStrip). */
export function Stat({ label, value, sub, tone, size = 'md', help, className, align = 'left' }: StatProps) {
  const vs = size === 'lg' ? 'text-28 font-medium' : size === 'sm' ? 'text-13 font-medium' : 'text-20 font-medium';
  return (
    <div className={cn('flex min-w-0 flex-col gap-0.5', align === 'right' && 'items-end text-right', className)}>
      <span className="label-caps flex items-center gap-1 truncate">
        {label}
        {help ? (
          <Tooltip wide content={help}>
            <span tabIndex={0} className="inline-flex cursor-help text-faint" aria-label={`About ${typeof label === 'string' ? label : 'this stat'}`}>
              <Icon name="info" size={12} />
            </span>
          </Tooltip>
        ) : null}
      </span>
      <span
        className={cn(
          'num truncate tracking-[-0.02em]',
          vs,
          tone === 'bull' && 'text-bull',
          tone === 'bear' && 'text-bear',
          tone === 'warn' && 'text-warn',
          tone === 'muted' && 'text-muted',
        )}
      >
        {value}
      </span>
      {sub ? <span className="num truncate text-12 text-muted">{sub}</span> : null}
    </div>
  );
}

/** Horizontal row of Stats divided by hairlines; wraps to a 2-col grid on mobile. */
export function StatStrip({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'grid grid-cols-2 border-line sm:flex sm:divide-x sm:divide-line',
        '[&>*]:px-3 [&>*]:py-2.5 sm:[&>*]:flex-1 max-sm:[&>*]:border-b max-sm:[&>*:nth-child(odd)]:border-r',
        className,
      )}
    >
      {children}
    </div>
  );
}

/* ───────────── Meter ───────────── */

export interface MeterProps {
  /** 0..max */
  value: number;
  max?: number;
  /** Tone of the fill. `auto-risk` goes muted→warn→bear as it fills (loss limits). */
  tone?: 'bull' | 'bear' | 'warn' | 'accent' | 'text' | 'auto-risk';
  label?: string;
  /** Text to the right of the bar. */
  valueText?: ReactNode;
  /** Tick marks as fractions 0..1 (e.g. score thresholds). */
  marks?: number[];
  size?: 'xs' | 'sm' | 'md';
  className?: string;
}

/** Thin horizontal bar for scores, loss-limit usage, progress to target. */
export function Meter({ value, max = 100, tone = 'text', label, valueText, marks, size = 'sm', className }: MeterProps) {
  const f = Math.max(0, Math.min(1, max ? value / max : 0));
  const resolved = tone === 'auto-risk' ? (f >= 0.85 ? 'bear' : f >= 0.6 ? 'warn' : 'text') : tone;
  const fill = {
    bull: 'bg-bull',
    bear: 'bg-bear',
    warn: 'bg-warn',
    accent: 'bg-accent',
    text: 'bg-muted',
  }[resolved];
  const h = size === 'xs' ? 'h-[3px]' : size === 'md' ? 'h-1.5' : 'h-1';
  return (
    <div className={cn('flex min-w-0 items-center gap-2', className)}>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
        className={cn('relative min-w-8 flex-1 overflow-hidden rounded-full bg-raised', h)}
      >
        <div
          className={cn('absolute inset-y-0 left-0 rounded-full transition-[width] duration-300 ease-out', fill)}
          style={{ width: `${f * 100}%` }}
        />
        {marks?.map((m) => (
          <span key={m} aria-hidden className="absolute inset-y-0 w-px bg-bg" style={{ left: `${m * 100}%` }} />
        ))}
      </div>
      {valueText !== undefined ? <span className="num shrink-0 text-12 text-muted">{valueText}</span> : null}
    </div>
  );
}

/* ───────────── Skeleton ───────────── */

export function Skeleton({ className, lines, style }: { className?: string; lines?: number; style?: React.CSSProperties }) {
  if (lines) {
    return (
      <div className={cn('flex flex-col gap-2', className)} aria-hidden>
        {Array.from({ length: lines }, (_, i) => (
          <div key={i} className="skeleton h-3 rounded-[3px]" style={{ width: `${92 - ((i * 23) % 40)}%` }} />
        ))}
      </div>
    );
  }
  return <div aria-hidden style={style} className={cn('skeleton rounded-[3px]', className ?? 'h-3 w-full')} />;
}

/* ───────────── Empty / error ───────────── */

export interface EmptyStateProps {
  icon?: IconName;
  /** What will appear here. */
  title: ReactNode;
  /** How to get it. */
  body?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
  className?: string;
}

/** Says what will appear and how to get it. No illustrations. */
export function EmptyState({ icon, title, body, action, compact, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-start gap-1.5 text-left',
        compact ? 'px-3 py-4' : 'mx-auto max-w-sm items-center px-4 py-10 text-center',
        className,
      )}
    >
      {icon ? (
        <span className={cn('mb-1 flex items-center justify-center text-faint', !compact && 'h-8 w-8 rounded-panel border border-line')}>
          <Icon name={icon} size={16} />
        </span>
      ) : null}
      <p className="text-13 font-medium text-text">{title}</p>
      {body ? <p className="text-12 leading-[1.5] text-muted">{body}</p> : null}
      {action ? <div className="mt-2">{action}</div> : null}
    </div>
  );
}

export function ErrorState({
  title = 'Couldn’t load this',
  error,
  onRetry,
  compact,
  className,
}: {
  title?: ReactNode;
  error?: unknown;
  onRetry?: () => void;
  compact?: boolean;
  className?: string;
}) {
  const msg = error instanceof Error ? error.message : typeof error === 'string' ? error : undefined;
  return (
    <div role="alert" className={cn('flex flex-col gap-1.5', compact ? 'px-3 py-4' : 'mx-auto max-w-sm items-center px-4 py-10 text-center', className)}>
      <p className="flex items-center gap-1.5 text-13 font-medium text-text">
        <Icon name="alert" size={14} className="text-bear" />
        {title}
      </p>
      {msg ? <p className="num break-all text-11 text-muted">{msg}</p> : null}
      {onRetry ? (
        <Button size="sm" icon="refresh" onClick={onRetry} className="mt-1">
          Retry
        </Button>
      ) : null}
    </div>
  );
}
