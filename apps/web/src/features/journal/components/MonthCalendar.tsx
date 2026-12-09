'use client';
import type { JournalDay } from '@kz/core';
import { cn } from '@/components/ui';
import type { DayPnl } from '@/features/trades/lib/stats';
import { moneyShort } from '@/features/trades/lib/format';
import { addDays, dowOf } from '@/features/trades/lib/time';

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function monthGrid(month: string): string[][] {
  const first = month + '-01';
  let d = addDays(first, -dowOf(first));
  const weeks: string[][] = [];
  for (let w = 0; w < 6; w++) {
    const wk: string[] = [];
    for (let i = 0; i < 7; i++) {
      wk.push(d);
      d = addDays(d, 1);
    }
    weeks.push(wk);
    if (d.slice(0, 7) !== month) break;
  }
  return weeks;
}

/** Month calendar: day P&L, trade count, notes dot, week totals column (legacy layout, tighter). */
export function MonthCalendar({
  month,
  byDay,
  notes,
  selected,
  today,
  onSelect,
}: {
  month: string;
  byDay: Map<string, DayPnl>;
  notes: Record<string, JournalDay>;
  selected: string;
  today: string;
  onSelect: (d: string) => void;
}) {
  const weeks = monthGrid(month);
  const hasNote = (d: string) => {
    const n = notes[d];
    return !!n && !!(n.plan?.trim() || n.review?.trim() || n.mood?.length);
  };
  return (
    <div role="grid" aria-label="Trading calendar" className="grid grid-cols-7 gap-px bg-line sm:grid-cols-[repeat(7,minmax(0,1fr))_minmax(0,0.9fr)]">
      {DOW.map((d) => (
        <div key={d} role="columnheader" className="label-caps bg-bg px-2 py-1.5">
          {d}
        </div>
      ))}
      <div role="columnheader" className="label-caps bg-bg px-2 py-1.5 max-sm:hidden">
        Week
      </div>
      {weeks.map((wk, wi) => {
        let wp = 0, wn = 0;
        for (const d of wk) {
          const o = byDay.get(d);
          if (o && d.slice(0, 7) === month) {
            wp += o.pnl;
            wn += o.n;
          }
        }
        return (
          <div key={wi} role="row" className="contents">
            {wk.map((d) => {
              const o = byDay.get(d);
              const out = d.slice(0, 7) !== month;
              const sel = d === selected;
              const weekend = dowOf(d) === 0 || dowOf(d) === 6;
              return (
                <button
                  key={d}
                  type="button"
                  role="gridcell"
                  aria-selected={sel}
                  aria-label={`${d}${o ? `, ${moneyShort(o.pnl)}, ${o.n} trades` : ''}${hasNote(d) ? ', has notes' : ''}`}
                  onClick={() => onSelect(d)}
                  className={cn(
                    'group relative isolate flex min-h-16 flex-col items-start bg-bg px-2 py-1.5 text-left focus-visible:z-[1] max-sm:min-h-12 max-sm:px-1.5 lg:min-h-24',
                    out && '[&>*]:opacity-40',
                    sel && 'shadow-[inset_0_0_0_1.5px_var(--accent)]',
                  )}
                >
                  <span aria-hidden className={cn('absolute inset-0 -z-10 transition-colors duration-[var(--dur)] group-hover:bg-hover', o && !out && o.pnl > 0 && 'bg-bull-soft group-hover:bg-bull-soft', o && !out && o.pnl < 0 && 'bg-bear-soft group-hover:bg-bear-soft')} />
                  <span className={cn('num flex items-center gap-1 text-11', d === today ? 'font-semibold text-text underline underline-offset-2' : weekend ? 'text-faint' : 'text-muted')}>
                    {+d.slice(8)}
                    {hasNote(d) ? <span className="h-1 w-1 rounded-full bg-text" aria-hidden /> : null}
                  </span>
                  {o ? (
                    <span className="mt-auto flex w-full flex-col">
                      <span className={cn('num text-13 font-medium max-sm:text-11', o.pnl > 0 ? 'text-bull' : o.pnl < 0 ? 'text-bear' : 'text-muted')}>{moneyShort(o.pnl)}</span>
                      <span className="num text-11 text-faint max-sm:hidden">
                        {o.n} trade{o.n > 1 ? 's' : ''}
                      </span>
                    </span>
                  ) : null}
                </button>
              );
            })}
            <div role="gridcell" className="flex min-h-16 flex-col bg-panel lg:min-h-24 px-2 py-1.5 max-sm:hidden">
              <span className="num text-11 text-faint">W{wi + 1}</span>
              {wn ? (
                <span className="mt-auto flex flex-col">
                  <span className={cn('num text-13 font-medium', wp > 0 ? 'text-bull' : wp < 0 ? 'text-bear' : 'text-muted')}>{moneyShort(wp)}</span>
                  <span className="num text-11 text-faint">{wn} trades</span>
                </span>
              ) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}
