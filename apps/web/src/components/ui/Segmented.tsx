'use client';
import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { cn } from './cn';

export interface SegmentedOption<V extends string> {
  value: V;
  label: ReactNode;
  /** Accessible label when `label` is not plain text. */
  ariaLabel?: string;
  disabled?: boolean;
}

export interface SegmentedProps<V extends string> {
  options: readonly SegmentedOption<V>[];
  value: V;
  onChange: (value: V) => void;
  size?: 'sm' | 'md';
  /** Render labels in mono (timeframes, tickers). */
  mono?: boolean;
  /** Accessible name for the group. */
  label: string;
  className?: string;
  block?: boolean;
}

/**
 * Compact single-choice control (timeframe, instrument, view toggles).
 * Radio-group semantics: arrow keys move + select, one tab stop.
 */
export function Segmented<V extends string>({
  options,
  value,
  onChange,
  size = 'md',
  mono,
  label,
  className,
  block,
}: SegmentedProps<V>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const enabled = options.filter((o) => !o.disabled);
  const onKey = (e: KeyboardEvent) => {
    const i = enabled.findIndex((o) => o.value === value);
    let n = -1;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') n = (i + 1) % enabled.length;
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') n = (i - 1 + enabled.length) % enabled.length;
    else if (e.key === 'Home') n = 0;
    else if (e.key === 'End') n = enabled.length - 1;
    if (n < 0) return;
    e.preventDefault();
    const next = enabled[n];
    onChange(next.value);
    refs.current[options.indexOf(next)]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKey}
      className={cn(
        'inline-flex items-center gap-px rounded-ctl border border-line bg-bg p-px',
        size === 'sm' ? 'h-6' : 'h-7',
        block && 'flex w-full',
        className,
      )}
    >
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={o.ariaLabel}
            tabIndex={on ? 0 : -1}
            disabled={o.disabled}
            onClick={() => onChange(o.value)}
            className={cn(
              'h-full rounded-[3px] px-2 font-medium transition-colors duration-[var(--dur)] ease-out disabled:opacity-40',
              size === 'sm' ? 'text-11' : 'text-12',
              mono && 'num',
              block && 'flex-1',
              on ? 'bg-raised text-text shadow-[0_0_0_1px_var(--line-strong)]' : 'text-muted hover:text-text',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export interface TabItem<V extends string> {
  value: V;
  label: ReactNode;
  /** Small count next to the label. */
  count?: number;
  disabled?: boolean;
}

export interface TabsProps<V extends string> {
  items: readonly TabItem<V>[];
  value: V;
  onChange: (value: V) => void;
  label: string;
  className?: string;
  /** Stretch tabs to fill the row (mobile rail). */
  fill?: boolean;
  /** id prefix: tab i gets `${idBase}-tab-${value}`, controls `${idBase}-panel-${value}`. */
  idBase?: string;
}

/**
 * Underline tabs for switching panels within a region. Pair each panel with
 * <TabPanel idBase value active>. Arrow keys move between tabs.
 */
export function Tabs<V extends string>({ items, value, onChange, label, className, fill, idBase }: TabsProps<V>) {
  const auto = useId();
  const base = idBase ?? auto;
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: KeyboardEvent) => {
    const en = items.filter((t) => !t.disabled);
    const i = en.findIndex((t) => t.value === value);
    let n = -1;
    if (e.key === 'ArrowRight') n = (i + 1) % en.length;
    else if (e.key === 'ArrowLeft') n = (i - 1 + en.length) % en.length;
    if (n < 0) return;
    e.preventDefault();
    onChange(en[n].value);
    refs.current[items.indexOf(en[n])]?.focus();
  };
  return (
    <div
      role="tablist"
      aria-label={label}
      onKeyDown={onKey}
      className={cn('no-scrollbar flex h-9 items-stretch gap-4 overflow-x-auto hairline-b', fill && 'gap-0', className)}
    >
      {items.map((t, i) => {
        const on = t.value === value;
        return (
          <button
            key={t.value}
            ref={(el) => {
              refs.current[i] = el;
            }}
            id={`${base}-tab-${t.value}`}
            role="tab"
            type="button"
            aria-selected={on}
            aria-controls={`${base}-panel-${t.value}`}
            tabIndex={on ? 0 : -1}
            disabled={t.disabled}
            onClick={() => onChange(t.value)}
            className={cn(
              'relative flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap text-13 transition-colors duration-[var(--dur)] ease-out disabled:opacity-40',
              fill && 'flex-1',
              on ? 'font-medium text-text' : 'text-muted hover:text-text',
            )}
          >
            {t.label}
            {t.count !== undefined ? (
              <span className={cn('num text-11', on ? 'text-muted' : 'text-faint')}>{t.count}</span>
            ) : null}
            <span
              aria-hidden
              className={cn(
                'absolute inset-x-0 bottom-0 h-[2px] transition-opacity duration-[var(--dur)]',
                on ? 'bg-text opacity-100' : 'opacity-0',
              )}
            />
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel<V extends string>({
  idBase,
  value,
  active,
  children,
  className,
}: {
  idBase: string;
  value: V;
  active: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role="tabpanel"
      id={`${idBase}-panel-${value}`}
      aria-labelledby={`${idBase}-tab-${value}`}
      hidden={!active}
      className={className}
    >
      {active ? children : null}
    </div>
  );
}
