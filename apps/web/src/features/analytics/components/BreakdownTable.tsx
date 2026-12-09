'use client';
import { cn } from '@/components/ui';
import type { GroupRow } from '@/features/trades/lib/group';
import { fmtPf, fmtR, money, pct, tone } from '@/features/trades/lib/format';

/**
 * Compact breakdown: label, trades, win rate, P&L with a centred diverging bar, avg R.
 * Used for setup / symbol / session / weekday / hour / side / mistakes / rating.
 */
export function BreakdownTable({ rows, empty = 'Nothing in this period.', limit = 10, onSelect, showPf }: { rows: GroupRow[]; empty?: string; limit?: number; onSelect?: (key: string) => void; showPf?: boolean }) {
  if (!rows.length) return <p className="px-3 py-4 text-12 text-muted">{empty}</p>;
  const shown = rows.slice(0, limit);
  return (
    <table className="w-full table-fixed border-collapse text-12">
      <thead>
        <tr className="h-7 whitespace-nowrap text-11 uppercase tracking-[0.05em] text-muted hairline-b">
          <th className="w-[38%] px-3 text-left font-medium" />
          <th className="w-10 px-1 text-right font-medium">N</th>
          <th className="w-12 px-1 text-right font-medium">Win</th>
          <th className="px-3 text-right font-medium">P&amp;L</th>
          {showPf ? <th className="w-12 px-1 text-right font-medium max-sm:hidden">PF</th> : null}
          <th className="w-[4.75rem] px-3 text-right font-medium">Avg R</th>
        </tr>
      </thead>
      <tbody>
        {shown.map((r) => (
          <tr
            key={r.key}
            onClick={onSelect ? () => onSelect(r.key) : undefined}
            tabIndex={onSelect ? 0 : undefined}
            onKeyDown={onSelect ? (e) => e.key === 'Enter' && onSelect(r.key) : undefined}
            className={cn('h-7 hairline-b last:shadow-none', onSelect && 'cursor-pointer hover:bg-hover focus-visible:bg-hover focus-visible:outline-none')}
          >
            <td className="truncate px-3" title={r.label}>
              {r.label}
            </td>
            <td className="num px-1 text-right text-muted">{r.n}</td>
            <td className="num px-1 text-right text-muted">{r.w + r.l ? pct(r.wr) : '—'}</td>
            <td className="px-3">
              <div className="flex items-center justify-end gap-2">
                <span className="relative hidden h-1 w-14 shrink-0 rounded-full bg-raised sm:block" aria-hidden>
                  <span className={cn('absolute inset-y-0 rounded-full', r.pnl >= 0 ? 'left-1/2 bg-bull' : 'right-1/2 bg-bear')} style={{ width: `${r.weight * 50}%` }} />
                </span>
                <span className={cn('num w-20 text-right', tone(r.pnl) === 'pos' && 'text-bull', tone(r.pnl) === 'neg' && 'text-bear')}>{money(r.pnl)}</span>
              </div>
            </td>
            {showPf ? <td className="num px-1 text-right text-muted max-sm:hidden">{fmtPf(r.pf, r.n)}</td> : null}
            <td className="num px-3 text-right">{r.avgR == null ? <span className="text-faint">—</span> : fmtR(r.avgR)}</td>
          </tr>
        ))}
      </tbody>
      {rows.length > limit ? (
        <tfoot>
          <tr>
            <td colSpan={6} className="num px-3 py-1.5 text-11 text-faint">
              +{rows.length - limit} more
            </td>
          </tr>
        </tfoot>
      ) : null}
    </table>
  );
}
