'use client';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { DataQuality } from '@kz/core';
import { cn } from './cn';
import { Tooltip } from './Tooltip';

export type Tone = 'neutral' | 'bull' | 'bear' | 'warn' | 'accent' | 'muted';

const toneCls: Record<Tone, string> = {
  neutral: 'border-line text-text',
  muted: 'border-line text-muted',
  bull: 'border-transparent bg-bull-soft text-bull',
  bear: 'border-transparent bg-bear-soft text-bear',
  warn: 'border-transparent bg-warn-soft text-warn',
  accent: 'border-transparent bg-accent-soft text-accent',
};

const dotCls: Record<Tone, string> = {
  neutral: 'bg-text',
  muted: 'bg-faint',
  bull: 'bg-bull',
  bear: 'bg-bear',
  warn: 'bg-warn',
  accent: 'bg-accent',
};

export interface BadgeProps {
  tone?: Tone;
  children: ReactNode;
  /** Leading status dot. `pulse` animates it (live states only). */
  dot?: boolean | 'pulse';
  /** Mono + uppercase, for codes like LONG, PDH, MSS. */
  mono?: boolean;
  className?: string;
  title?: string;
}

/** Small status label. Colour only means direction, money or state. */
export function Badge({ tone = 'muted', children, dot, mono, className, title }: BadgeProps) {
  return (
    <span
      title={title}
      className={cn(
        'inline-flex h-[18px] shrink-0 items-center gap-1 whitespace-nowrap rounded-[3px] border px-1.5 text-11 font-medium leading-none',
        mono && 'num uppercase tracking-[0.02em]',
        toneCls[tone],
        className,
      )}
    >
      {dot ? <Dot tone={tone} pulse={dot === 'pulse'} /> : null}
      {children}
    </span>
  );
}

export function Dot({ tone = 'muted', pulse, className }: { tone?: Tone; pulse?: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('inline-block h-1.5 w-1.5 shrink-0 rounded-full', dotCls[tone], pulse && 'animate-pulse-soft', className)}
    />
  );
}

export const QUALITY_META: Record<DataQuality, { label: string; short: string; tone: Tone; explain: string }> = {
  realtime: {
    label: 'REALTIME',
    short: 'RT',
    tone: 'bull',
    explain: 'Live exchange prints. What you see is what is trading now.',
  },
  synthetic: {
    label: 'SYNTHETIC',
    short: 'SYN',
    tone: 'warn',
    explain:
      'Built from real-time QQQ/SPY × the futures ratio of the last 30 delayed minutes. Tracks the future closely but is not a CME print. Re-checked when delayed futures arrive.',
  },
  delayed: {
    label: 'DELAYED 10m',
    short: 'DLY',
    tone: 'warn',
    explain: 'CME futures from the free feed, about 10 minutes behind the exchange. Fine for session levels, late for entries.',
  },
  replay: {
    label: 'REPLAY',
    short: 'RPL',
    tone: 'muted',
    explain: 'Recorded or generated bars (demo mode, backtests). Not the live market.',
  },
};

export interface QualityBadgeProps {
  quality: DataQuality;
  /** Use the 2–3 letter code (top strip, table cells). */
  compact?: boolean;
  /** Only the coloured dot (tight mobile strips); label stays in aria-label + tooltip. */
  dotOnly?: boolean;
  /** Disable the explanatory tooltip. */
  noTooltip?: boolean;
  className?: string;
}

/** Shows how trustworthy a price is. Required next to every price, bar source, alert and setup. */
export function QualityBadge({ quality, compact, dotOnly, noTooltip, className }: QualityBadgeProps) {
  const m = QUALITY_META[quality];
  const badge = (
    <span
      tabIndex={noTooltip ? undefined : 0}
      aria-label={`Data quality: ${m.label}`}
      className={cn(
        'num inline-flex h-[18px] shrink-0 cursor-default items-center gap-1 whitespace-nowrap rounded-[3px] border text-[10.5px] font-medium leading-none tracking-[0.04em]',
        dotOnly ? 'w-[18px] justify-center px-0' : 'px-1.5',
        toneCls[m.tone],
        className,
      )}
    >
      <Dot tone={m.tone} pulse={quality === 'realtime' || quality === 'synthetic'} />
      {dotOnly ? null : compact ? m.short : m.label}
    </span>
  );
  if (noTooltip) return badge;
  return (
    <Tooltip
      wide
      content={
        <>
          <span className="num mb-0.5 block text-11 font-medium tracking-[0.04em] text-muted">{m.label}</span>
          {m.explain}
        </>
      }
    >
      {badge}
    </Tooltip>
  );
}

/** Keyboard key hint. `<Kbd>G</Kbd> <Kbd>D</Kbd>` */
export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        'num inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-[3px] border border-line border-b-line-strong bg-raised px-1 text-11 leading-none text-muted',
        className,
      )}
    >
      {children}
    </kbd>
  );
}

export interface ChipProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onChange'> {
  selected?: boolean;
  /** Tone used when selected (e.g. bear for mistakes). */
  tone?: Exclude<Tone, 'muted' | 'neutral'>;
  onChange?: (selected: boolean) => void;
}

/** Toggle chip for multi-select tags (mistakes, mood, filters). */
export function Chip({ selected, tone = 'accent', onChange, className, children, onClick, ...rest }: ChipProps) {
  return (
    <button
      type="button"
      aria-pressed={!!selected}
      onClick={(e) => {
        onClick?.(e);
        onChange?.(!selected);
      }}
      className={cn(
        'inline-flex h-6 items-center gap-1 rounded-ctl border px-2 text-12 transition-colors duration-[var(--dur)] ease-out',
        selected ? toneCls[tone] : 'border-line text-muted hover:border-line-strong hover:text-text',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}
