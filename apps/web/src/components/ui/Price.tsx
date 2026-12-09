'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from './cn';
import { fmtMoney, fmtPct, fmtPrice, fmtPts, fmtR, signTone } from './format';

export interface PriceProps {
  value: number | null | undefined;
  decimals?: number;
  /** Flash bull/bear background briefly when the value changes. Default true. */
  flash?: boolean;
  /** Colour the digits by the last tick direction. Default false. */
  tickColor?: boolean;
  size?: 11 | 12 | 13 | 15 | 20 | 28;
  className?: string;
}

const sizeCls = { 11: 'text-11', 12: 'text-12', 13: 'text-13', 15: 'text-15', 20: 'text-20', 28: 'text-28' } as const;

/** Mono price that flashes on change. Use for every live price. */
export function Price({ value, decimals = 2, flash = true, tickColor, size = 13, className }: PriceProps) {
  const prev = useRef<number | null | undefined>(value);
  const [dir, setDir] = useState<'up' | 'down' | null>(null);
  const [k, setK] = useState(0);
  useEffect(() => {
    const p = prev.current;
    prev.current = value;
    if (p == null || value == null || p === value) return;
    setDir(value > p ? 'up' : 'down');
    setK((x) => x + 1);
  }, [value]);
  return (
    <span
      key={flash ? k : undefined}
      className={cn(
        'num inline-block rounded-[2px] px-[2px] -mx-[2px]',
        sizeCls[size],
        flash && dir === 'up' && 'flash-up',
        flash && dir === 'down' && 'flash-down',
        tickColor && dir === 'up' && 'text-bull',
        tickColor && dir === 'down' && 'text-bear',
        className,
      )}
    >
      {fmtPrice(value, decimals)}
    </span>
  );
}

export interface DeltaProps {
  value: number | null | undefined;
  /** pts: +12.50 · money: +$1,250 · pct: +0.42% · r: +2.1R */
  unit?: 'pts' | 'money' | 'pct' | 'r';
  decimals?: number;
  /** Show ▲▼ glyph. */
  arrow?: boolean;
  /** Don't colour (e.g. inside a coloured row). */
  plain?: boolean;
  size?: 11 | 12 | 13 | 15 | 20 | 28;
  className?: string;
  suffix?: ReactNode;
}

/** Signed change, coloured bull/bear. Zero and null are muted. */
export function Delta({ value, unit = 'pts', decimals, arrow, plain, size = 13, className, suffix }: DeltaProps) {
  const tone = signTone(value);
  const text =
    unit === 'money'
      ? fmtMoney(value, { signed: true })
      : unit === 'pct'
        ? fmtPct(value, decimals ?? 2, true)
        : unit === 'r'
          ? fmtR(value, decimals ?? 1)
          : fmtPts(value, decimals ?? 2);
  return (
    <span
      className={cn(
        'num whitespace-nowrap',
        sizeCls[size],
        !plain && (tone === 'bull' ? 'text-bull' : tone === 'bear' ? 'text-bear' : 'text-muted'),
        className,
      )}
    >
      {arrow && value ? <span aria-hidden className="mr-0.5 text-[0.8em]">{value > 0 ? '▲' : '▼'}</span> : null}
      {text}
      {suffix}
    </span>
  );
}
