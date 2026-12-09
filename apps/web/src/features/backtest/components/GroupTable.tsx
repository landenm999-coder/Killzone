'use client';
import type { BacktestGroupStats } from '@kz/core';
import { cn } from '@/components/ui';
import { fmtR, money, pct } from '@/features/trades/lib/format';

/** Breakdown of backtest stats by a dimension (session, level kind, score bucket…). */
export function GroupTable({ groups, order, label = (k: string) => k }: { groups: Record<string, BacktestGroupStats>; order?: string[]; label?: (k: string) => string }) {
  let keys = Object.keys(groups);
  if (order) keys = order.filter((k) => groups[k]).concat(keys.filter((k) => !order.includes(k)));
  else keys.sort((a, b) => groups[b].totalR - groups[a].totalR);
  if (!keys.length) return <p className="px-3 py-4 text-12 text-muted">No trades.</p>;
  const mx = Math.max(0.01, ...keys.map((k) => Math.abs(groups[k].totalR)));
  return (
    <table className="w-full table-fixed border-collapse text-12">
      <thead>
        <tr className="h-7 whitespace-nowrap text-11 uppercase tracking-[0.05em] text-muted hairline-b">
          <th className="w-[34%] px-3 text-left font-medium" />
          <th className="w-9 px-1 text-right font-medium">N</th>
          <th className="w-12 px-1 text-right font-medium">Win</th>
          <th className="px-3 text-right font-medium">Total R</th>
          <th className="w-[4.75rem] px-1 text-right font-medium max-sm:hidden">Exp R</th>
          <th className="w-24 px-3 text-right font-medium max-sm:hidden">Net</th>
        </tr>
      </thead>
      <tbody>
        {keys.map((k) => {
          const g = groups[k];
          return (
            <tr key={k} className="h-7 hairline-b last:shadow-none">
              <td className="truncate px-3" title={label(k)}>
                {label(k)}
              </td>
              <td className="num px-1 text-right text-muted">{g.trades}</td>
              <td className="num px-1 text-right text-muted">{g.trades ? pct(g.winRate) : '—'}</td>
              <td className="px-3">
                <div className="flex items-center justify-end gap-2">
                  <span className="relative hidden h-1 w-12 shrink-0 rounded-full bg-raised sm:block" aria-hidden>
                    <span className={cn('absolute inset-y-0 rounded-full', g.totalR >= 0 ? 'left-1/2 bg-bull' : 'right-1/2 bg-bear')} style={{ width: `${(Math.abs(g.totalR) / mx) * 50}%` }} />
                  </span>
                  <span className={cn('num w-14 text-right', g.totalR > 0 && 'text-bull', g.totalR < 0 && 'text-bear')}>{fmtR(g.totalR, 1)}</span>
                </div>
              </td>
              <td className="num px-1 text-right max-sm:hidden">{fmtR(g.expectancyR)}</td>
              <td className={cn('num px-3 text-right max-sm:hidden', g.netPnl > 0 && 'text-bull', g.netPnl < 0 && 'text-bear')}>{money(g.netPnl).replace(/\.\d\d$/, '')}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
