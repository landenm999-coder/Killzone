'use client';
import { cn } from '@/components/ui';

/**
 * 1–5 execution rating. Local primitive (not in components/ui): segmented-style buttons where
 * clicking the current value clears it, like the legacy star control. Filled cells up to the value.
 */
export function RatingInput({ value, onChange, id }: { value: number; onChange: (v: number) => void; id?: string }) {
  return (
    <div id={id} role="radiogroup" aria-label="Execution rating" className="inline-flex h-7 items-center gap-px rounded-ctl border border-line bg-bg p-px">
      {[1, 2, 3, 4, 5].map((i) => {
        const on = i <= value;
        return (
          <button
            key={i}
            type="button"
            role="radio"
            aria-checked={i === value}
            aria-label={`${i} of 5`}
            onClick={() => onChange(i === value ? 0 : i)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); onChange(Math.min(5, value + 1)); }
              if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); onChange(Math.max(0, value - 1)); }
              if (e.key === '0' || e.key === 'Backspace') { e.preventDefault(); onChange(0); }
            }}
            className={cn(
              'num h-full w-7 rounded-[3px] text-12 font-medium transition-colors duration-[var(--dur)] ease-out',
              on ? 'bg-raised text-text shadow-[0_0_0_1px_var(--line-strong)]' : 'text-faint hover:text-text',
            )}
          >
            {i}
          </button>
        );
      })}
      <span className="num px-2 text-11 text-faint" aria-hidden>
        {value ? `${value}/5` : 'unrated'}
      </span>
    </div>
  );
}

/** Read-only rating: five 6px bars, filled up to the value. */
export function RatingBars({ value, className }: { value?: number; className?: string }) {
  if (!value) return <span className={cn('text-faint', className)}>—</span>;
  return (
    <span className={cn('inline-flex items-center gap-[2px] align-middle', className)} role="img" aria-label={`${value} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={cn('h-2.5 w-[3px] rounded-[1px]', i <= value ? 'bg-text' : 'bg-line-strong')} />
      ))}
    </span>
  );
}
