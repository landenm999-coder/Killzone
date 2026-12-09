'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import type { Trade } from '@kz/core';
import { Button, ErrorState, IconButton, Input, Meter, cn, fmtTime } from '@/components/ui';
import { useHotkeys } from '@/hooks/useHotkeys';
import { PageHead } from '@/features/trades/components/PageHead';
import { TradeDrawer } from '@/features/trades/components/TradeDrawer';
import { TradeFormDialog } from '@/features/trades/components/TradeFormDialog';
import { adherence } from '@/features/trades/lib/adherence';
import { fmtR, money, pct, tone } from '@/features/trades/lib/format';
import { symbolRoot } from '@/features/trades/lib/instruments';
import { dailyLossStatus, dailyPnl, stats } from '@/features/trades/lib/stats';
import { addDays, addMonths, longDate, monthLabel } from '@/features/trades/lib/time';
import { useJournalContext, useJournalDays, useTrades } from '@/features/trades/store';
import { useSetups } from '@/features/trades/useSetups';
import { DayModel } from './components/DayModel';
import { DayNotes } from './components/DayNotes';
import { MonthCalendar, monthGrid } from './components/MonthCalendar';

function Section({ title, meta, children, actions }: { title: string; meta?: React.ReactNode; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="hairline-b">
      <header className="flex h-9 items-center gap-2 px-3 hairline-b">
        <h3 className="text-12 font-semibold">{title}</h3>
        {meta ? <span className="num text-11 text-faint">{meta}</span> : null}
        {actions ? <div className="ml-auto flex items-center gap-1">{actions}</div> : null}
      </header>
      {children}
    </section>
  );
}

export function JournalPage() {
  const ctx = useJournalContext();
  const { all, status, error, reload } = useTrades();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const [day, setDay] = useState<string>('');
  const [month, setMonth] = useState<string>('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ open: boolean; initial?: Partial<Trade> }>({ open: false });

  // Initial day: ?date=, else today (trader tz / replay clock).
  useEffect(() => {
    const q = params.get('date');
    if (q && /^\d{4}-\d{2}-\d{2}$/.test(q)) {
      setDay(q);
      setMonth(q.slice(0, 7));
    } else if (!day && ctx.today) {
      setDay(ctx.today);
      setMonth(ctx.today.slice(0, 7));
    }
  }, [params, ctx.today]); // eslint-disable-line react-hooks/exhaustive-deps

  const select = (d: string) => {
    setDay(d);
    if (d.slice(0, 7) !== month) setMonth(d.slice(0, 7));
    router.replace(`${pathname}?date=${d}`, { scroll: false });
  };

  useHotkeys({
    ArrowLeft: () => day && select(addDays(day, -1)),
    ArrowRight: () => day && select(addDays(day, 1)),
    t: () => ctx.today && select(ctx.today),
  });

  const grid = useMemo(() => (month ? monthGrid(month) : []), [month]);
  const gFrom = grid[0]?.[0] ?? '';
  const gTo = grid.at(-1)?.[6] ?? '';
  const { days: notes, loaded } = useJournalDays(gFrom || '0000-00-00', gTo || '0000-00-00');

  const byDay = useMemo(() => new Map(dailyPnl(all).map((d) => [d.date, d])), [all]);
  const monthStats = useMemo(() => stats(all.filter((t) => t.date.slice(0, 7) === month)), [all, month]);
  const dayTrades = useMemo(() => all.filter((t) => t.date === day), [all, day]);
  const ds = useMemo(() => stats(dayTrades), [dayTrades]);
  const loss = dailyLossStatus(ds.net, ctx.dailyLossLimit);

  const { setups, loading: sLoading, error: sError, retry } = useSetups(day || undefined, day || undefined, ctx.tz);
  const adh = useMemo(() => adherence(dayTrades, setups, ctx.tz), [dayTrades, setups, ctx.tz]);

  const open = openId ? all.find((t) => t.id === openId) ?? null : null;
  const match = open ? adh.matches.get(open.id) : undefined;

  if (!day || !month) {
    return (
      <div className="flex flex-1 flex-col">
        <PageHead title="Journal" />
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col">
      <PageHead
        title="Journal"
        meta={
          monthStats.n ? (
            <span className="num">
              <span className={cn(tone(monthStats.net) === 'pos' && 'text-bull', tone(monthStats.net) === 'neg' && 'text-bear')}>{money(monthStats.net)}</span> · {monthStats.n} trades · {pct(monthStats.dwr)} green days
            </span>
          ) : (
            <span>No trades in {monthLabel(month)}</span>
          )
        }
        actions={
          <>
            <IconButton icon="chevron-left" label="Previous month" onClick={() => setMonth(addMonths(month, -1))} />
            <span className="num w-32 text-center text-13">{monthLabel(month)}</span>
            <IconButton icon="chevron-right" label="Next month" onClick={() => setMonth(addMonths(month, 1))} />
            <Button size="md" variant="ghost" onClick={() => select(ctx.today)} shortcut="T" className="max-sm:hidden">
              Today
            </Button>
          </>
        }
      />
      {status === 'error' ? <ErrorState compact title="Couldn’t load trades" error={error} onRetry={() => void reload()} /> : null}

      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)]">
        <div className="min-w-0 lg:border-r lg:border-line">
          <MonthCalendar month={month} byDay={byDay} notes={notes} selected={day} today={ctx.today} onSelect={select} />
        </div>

        <aside className="min-w-0 max-lg:hairline-t" aria-label={`Day ${day}`}>
          {/* Day header */}
          <div className="flex items-center gap-1 px-3 py-2 hairline-b">
            <IconButton icon="chevron-left" label="Previous day" onClick={() => select(addDays(day, -1))} />
            <Input type="date" aria-label="Journal date" value={day} onChange={(e) => e.target.value && select(e.target.value)} className="num w-36" />
            <IconButton icon="chevron-right" label="Next day" onClick={() => select(addDays(day, 1))} />
            <span className="ml-auto truncate text-12 text-muted">{longDate(day).replace(/, \d{4}$/, '')}</span>
          </div>
          <div className="flex items-end justify-between gap-3 px-3 py-3 hairline-b">
            <div>
              <p className="label-caps">Day P&amp;L</p>
              <p className={cn('num text-28 font-medium leading-none tracking-[-0.02em]', tone(ds.net) === 'pos' && 'text-bull', tone(ds.net) === 'neg' && 'text-bear')}>{money(ds.net)}</p>
              <p className="num mt-1 text-12 text-muted">{ds.n ? `${ds.n} trade${ds.n > 1 ? 's' : ''} · ${ds.w}W ${ds.l}L${ds.rCount ? ` · ${fmtR(ds.totalR, 1)}` : ''}` : 'No trades'}</p>
            </div>
            {loss ? (
              <div className="flex w-44 flex-col gap-1">
                <span className={cn('label-caps', loss.level === 'hit' && 'text-bear', loss.level === 'warn' && 'text-warn')}>{loss.level === 'hit' ? 'Daily limit hit' : 'Daily loss'}</span>
                <Meter value={loss.used * loss.limit} max={loss.limit} tone="auto-risk" label="Daily loss used" />
                <span className="num text-11 text-muted">{loss.level === 'hit' ? 'Stop trading for the day' : `$${Math.round(loss.remaining).toLocaleString('en-US')} left of $${Math.round(loss.limit).toLocaleString('en-US')}`}</span>
              </div>
            ) : (
              <span className="text-11 text-faint">Set a daily loss limit in Account</span>
            )}
          </div>

          <Section
            title="Trades"
            meta={dayTrades.length || undefined}
            actions={
              <Button size="sm" variant="ghost" icon="plus" onClick={() => setForm({ open: true, initial: { date: day } })}>
                Log trade
              </Button>
            }
          >
            {dayTrades.length ? (
              <ul>
                {dayTrades.map((t) => {
                  const m = adh.matches.get(t.id);
                  return (
                    <li key={t.id}>
                      <button type="button" onClick={() => setOpenId(t.id)} className="flex h-9 w-full items-center gap-2 px-3 text-left text-12 hairline-b last:shadow-none hover:bg-hover">
                        <span className="num w-10 text-muted">{t.time ?? '—'}</span>
                        <span className="num w-10 font-medium">{symbolRoot(t.symbol)}</span>
                        <span className={cn('num w-11 text-11', t.side === 'Long' ? 'text-bull' : 'text-bear')}>{t.side.toUpperCase()}</span>
                        <span className="min-w-0 flex-1 truncate text-muted">
                          {t.setupTag ?? 'Untagged'}
                          {t.mistakes?.length ? <span className="text-bear"> · {t.mistakes.join(', ')}</span> : null}
                        </span>
                        {m?.setupId ? <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" title="In model" /> : null}
                        <span className="num w-12 text-right text-muted">{t.r == null ? '' : fmtR(t.r, 1)}</span>
                        <span className={cn('num w-20 text-right', tone(t.pnl) === 'pos' && 'text-bull', tone(t.pnl) === 'neg' && 'text-bear')}>{money(t.pnl)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="px-3 py-3 text-12 text-muted">{status === 'ready' ? 'No trades this day.' : 'Loading…'}</p>
            )}
          </Section>

          <Section title="Notes">
            <DayNotes date={day} loaded={loaded} savedAtLabel={(t) => fmtTime(t, { tz: ctx.tz })} />
          </Section>

          <Section title="Model" meta={sLoading ? 'loading' : `${setups.length} setups`}>
            <DayModel setups={setups} adh={adh} tz={ctx.tz} loading={sLoading} error={sError} onRetry={retry} onOpenTrade={(t) => setOpenId(t.id)} />
          </Section>
        </aside>
      </div>

      <TradeDrawer
        trade={open}
        order={dayTrades.map((t) => t.id)}
        onNavigate={setOpenId}
        onClose={() => setOpenId(null)}
        onEdit={(t) => {
          setOpenId(null);
          setForm({ open: true, initial: t });
        }}
        accounts={ctx.accounts}
        matchedSetupId={match?.setupId ?? null}
        matchedVia={match?.via ?? null}
      />
      <TradeFormDialog open={form.open} initial={form.initial} onOpenChange={(o) => setForm((f) => ({ ...f, open: o }))} />
    </div>
  );
}
