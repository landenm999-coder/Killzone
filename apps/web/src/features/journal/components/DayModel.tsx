'use client';
import Link from 'next/link';
import type { Setup } from '@kz/core';
import { Badge, ErrorState, Skeleton, cn } from '@/components/ui';
import { isValidSetup, type Adherence } from '@/features/trades/lib/adherence';
import type { CalcTrade } from '@/features/trades/lib/calc';
import { fmtPrice, fmtR, money, tone } from '@/features/trades/lib/format';
import { symbolRoot } from '@/features/trades/lib/instruments';
import { zonedParts } from '@/features/trades/lib/time';

type Status = 'taken' | 'skipped' | 'open' | 'no-fill';

function statusOf(s: Setup, takenIds: Set<string>): Status {
  if (takenIds.has(s.id)) return 'taken';
  if (isValidSetup(s)) return 'skipped';
  if (s.stage === 'armed' || s.stage === 'shifted' || s.stage === 'swept') return 'open';
  return 'no-fill';
}

const BADGE: Record<Status, { label: string; tone: 'accent' | 'warn' | 'muted' | 'neutral' }> = {
  taken: { label: 'Taken', tone: 'accent' },
  skipped: { label: 'Skipped', tone: 'warn' },
  open: { label: 'Forming', tone: 'neutral' },
  'no-fill': { label: 'Not triggered', tone: 'muted' },
};

/** That day's detected setups vs trades: taken, skipped valid setups, and trades outside the model. */
export function DayModel({ setups, adh, tz, loading, error, onRetry, onOpenTrade }: { setups: Setup[]; adh: Adherence; tz: string; loading: boolean; error: unknown; onRetry: () => void; onOpenTrade: (t: CalcTrade) => void }) {
  if (error) return <ErrorState compact title="Couldn’t load setups" error={error} onRetry={onRetry} />;
  if (loading && !setups.length) return <Skeleton lines={3} className="p-3" />;
  const takenIds = new Set(adh.taken.map((s) => s.id));
  const sorted = [...setups].sort((a, b) => (a.sweep?.t ?? a.createdAt) - (b.sweep?.t ?? b.createdAt));
  const valid = setups.filter(isValidSetup);
  const takenValid = valid.filter((s) => takenIds.has(s.id)).length;

  return (
    <div className="flex flex-col">
      <div className="num flex flex-wrap gap-x-4 gap-y-1 px-3 py-2 text-12 text-muted hairline-b">
        <span>
          <span className="text-text">{takenValid}</span>/{valid.length} valid taken
        </span>
        <span>
          <span className={cn(adh.skipped.length ? 'text-warn' : 'text-text')}>{adh.skipped.length}</span> skipped
          {adh.skipped.length ? <span className="text-faint"> ({fmtR(adh.skippedR, 1)})</span> : null}
        </span>
        <span>
          <span className={cn(adh.outside.length ? 'text-bear' : 'text-text')}>{adh.outside.length}</span> outside the model
        </span>
      </div>
      {sorted.length ? (
        <ul>
          {sorted.map((s) => {
            const st = statusOf(s, takenIds);
            const p = zonedParts(s.sweep?.t ?? s.createdAt, tz);
            return (
              <li key={s.id}>
                <Link href={`/setups/${encodeURIComponent(s.id)}`} className="flex h-8 items-center gap-2 px-3 text-12 hairline-b hover:bg-hover">
                  <span className="num w-10 shrink-0 text-muted">{p.time}</span>
                  <span className="num w-7 shrink-0 font-medium">{s.root}</span>
                  <span className={cn('num w-11 shrink-0 text-11', s.direction === 'long' ? 'text-bull' : 'text-bear')}>{s.direction.toUpperCase()}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">
                    {s.sweep.level.kind.replace('_', ' ')} · {s.stage}
                    {s.entry != null ? <span className="num text-faint"> @ {fmtPrice(s.entry, s.root)}</span> : null}
                  </span>
                  <span className="num hidden w-8 text-right text-faint sm:inline">{s.score}</span>
                  <Badge tone={BADGE[st].tone}>{BADGE[st].label}</Badge>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="px-3 py-3 text-12 text-muted">No setups detected this day. They appear when a session level is swept and structure shifts.</p>
      )}
      {adh.outside.length ? (
        <div className="hairline-t">
          <p className="label-caps px-3 pb-1 pt-2">Trades outside the model</p>
          <ul>
            {adh.outside.map((t) => (
              <li key={t.id}>
                <button type="button" onClick={() => onOpenTrade(t)} className="flex h-8 w-full items-center gap-2 px-3 text-left text-12 hairline-b hover:bg-hover">
                  <span className="num w-10 text-muted">{t.time}</span>
                  <span className="num w-10 font-medium">{symbolRoot(t.symbol)}</span>
                  <span className={cn('num w-11 text-11', t.side === 'Long' ? 'text-bull' : 'text-bear')}>{t.side.toUpperCase()}</span>
                  <span className="min-w-0 flex-1 truncate text-muted">{t.setupTag ?? 'Untagged'}</span>
                  <span className={cn('num', tone(t.pnl) === 'pos' && 'text-bull', tone(t.pnl) === 'neg' && 'text-bear')}>{money(t.pnl)}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
