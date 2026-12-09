'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState, type ReactNode } from 'react';
import { DEFAULT_SESSIONS } from '@kz/engine';
import { Button, EmptyState, ErrorState, Select, Skeleton, Stat, StatStrip, cn, toast } from '@/components/ui';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { PageHead } from '@/features/trades/components/PageHead';
import { adherence } from '@/features/trades/lib/adherence';
import { inRange, periodRange, PERIODS, type Period } from '@/features/trades/lib/filters';
import { dur, fmtPf, fmtR, money, moneyHeadline, pct, tone } from '@/features/trades/lib/format';
import { bySetup, bySide, bySymbol, byRating, byWeekday, group, mistakeCost, RATING_ORDER, ratingLabel, SIDE_ORDER, WEEKDAY_ORDER } from '@/features/trades/lib/group';
import { stats, streakLabel } from '@/features/trades/lib/stats';
import { hourLabel, shortDate } from '@/features/trades/lib/time';
import { loadSampleData, useJournalContext, useTrades } from '@/features/trades/store';
import { useSetups } from '@/features/trades/useSetups';
import { DailyBars } from './charts/DailyBars';
import { EquityChart } from './charts/EquityChart';
import { AdherencePanel } from './components/AdherencePanel';
import { BreakdownTable } from './components/BreakdownTable';
import { PeriodPicker } from './components/PeriodPicker';
import { byEtHour, bySession, sessionOrder } from './sessions';

function Region({ title, meta, actions, children, className, flush = true }: { title: string; meta?: ReactNode; actions?: ReactNode; children: ReactNode; className?: string; flush?: boolean }) {
  return (
    <section className={cn('flex min-w-0 flex-col bg-bg', className)} aria-label={title}>
      <header className="flex h-9 shrink-0 items-center gap-2 px-3 hairline-b">
        <h2 className="truncate text-12 font-semibold">{title}</h2>
        {meta ? <span className="num truncate text-11 text-faint">{meta}</span> : null}
        {actions ? <div className="ml-auto flex items-center gap-1">{actions}</div> : null}
      </header>
      <div className={cn('min-h-0 flex-1', !flush && 'p-3')}>{children}</div>
    </section>
  );
}

function KV({ k, v, t }: { k: string; v: string; t?: 'pos' | 'neg' | 'flat' }) {
  return (
    <div className="flex h-7 items-center justify-between gap-3 px-3 hairline-b">
      <dt className="truncate text-12 text-muted">{k}</dt>
      <dd className={cn('num text-12', t === 'pos' && 'text-bull', t === 'neg' && 'text-bear')}>{v}</dd>
    </div>
  );
}

export function AnalyticsPage() {
  const { all, status, error, reload } = useTrades();
  const ctx = useJournalContext();
  const router = useRouter();
  const [period, setPeriod] = useLocalStorage<Period>('kz-analytics-period', { key: 'all' });
  const [account, setAccount] = useLocalStorage<string>('kz-analytics-account', '');
  const [busy, setBusy] = useState(false);

  const range = useMemo(() => (ctx.today ? periodRange(period, ctx.today) : {}), [period, ctx.today]);
  const T = useMemo(() => all.filter((t) => inRange(t.date, range) && (!account || t.accountId === account)), [all, range, account]);
  const st = useMemo(() => stats(T, ctx.startBalance), [T, ctx.startBalance]);
  const sessions = ctx.settings?.engine.sessions ?? DEFAULT_SESSIONS;

  const { setups, loading: setupsLoading } = useSetups(T[0]?.date, T[T.length - 1]?.date, ctx.tz);
  const adh = useMemo(() => adherence(T, setups, ctx.tz), [T, setups, ctx.tz]);

  const breakdowns = useMemo(() => {
    const hours = group(T, byEtHour(ctx.tz), { label: (k) => hourLabel(+k) });
    hours.sort((a, b) => +a.key - +b.key);
    return {
      setup: group(T, bySetup),
      symbol: group(T, bySymbol),
      session: group(T, bySession(ctx.tz, sessions), { order: sessionOrder(sessions) }),
      weekday: group(T, byWeekday, { order: WEEKDAY_ORDER }),
      hour: hours,
      side: group(T, bySide, { order: SIDE_ORDER }),
      mistakes: mistakeCost(T),
      rating: group(T, byRating, { order: RATING_ORDER, label: ratingLabel }),
    };
  }, [T, ctx.tz, sessions]);

  const eqPoints = useMemo(
    () =>
      st.curve.map((p, i) => ({
        v: p.v,
        dd: p.dd,
        date: p.t.date,
        readout: (
          <>
            <span className="text-faint">#{i + 1}</span>
            <span>
              {p.t.date} {p.t.time ?? ''}
            </span>
            <span className="text-text">
              {p.t.symbol} {p.t.side}
            </span>
            <span className={tone(p.t.pnl) === 'pos' ? 'text-bull' : tone(p.t.pnl) === 'neg' ? 'text-bear' : ''}>{money(p.t.pnl)}</span>
            <span>
              equity <span className="text-text">{money(p.v)}</span>
            </span>
            {p.dd < 0 ? <span className="text-bear">DD {money(p.dd)}</span> : null}
          </>
        ),
      })),
    [st.curve],
  );

  const dayBars = useMemo(
    () =>
      st.days.map((d) => ({
        key: d.date,
        label: d.date.slice(5),
        v: d.pnl,
        readout: (
          <>
            <span className="text-text">{shortDate(d.date)}</span>
            <span className={tone(d.pnl) === 'pos' ? 'text-bull' : tone(d.pnl) === 'neg' ? 'text-bear' : ''}>{money(d.pnl)}</span>
            <span>
              {d.n} trade{d.n > 1 ? 's' : ''} · {d.w}W {d.l}L
            </span>
            <span className="text-faint">click to open the day</span>
          </>
        ),
      })),
    [st.days],
  );

  const periodLabel = PERIODS.find((p) => p.key === period.key)?.long ?? '';
  const loading = status !== 'ready' && status !== 'error';

  const header = (
    <PageHead
      title="Analytics"
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {ctx.accounts.length > 1 ? (
            <Select aria-label="Account" className="w-40" value={account} onChange={setAccount} options={[{ value: '', label: 'All accounts' }, ...ctx.accounts.map((a) => ({ value: a.id, label: a.name }))]} />
          ) : null}
          <PeriodPicker value={period} onChange={setPeriod} />
        </div>
      }
    />
  );

  if (status === 'error') {
    return (
      <div className="flex flex-1 flex-col">
        {header}
        <ErrorState title="Couldn’t load your trades" error={error} onRetry={() => void reload()} />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex flex-1 flex-col">
        {header}
        <div className="grid grid-cols-2 gap-px bg-line hairline-b sm:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="flex flex-col gap-2 bg-bg px-3 py-3">
              <Skeleton className="h-2.5 w-16" />
              <Skeleton className="h-5 w-24" />
            </div>
          ))}
        </div>
        <div className="p-3">
          <Skeleton className="h-60 w-full" />
        </div>
      </div>
    );
  }

  if (!all.length) {
    return (
      <div className="flex flex-1 flex-col">
        {header}
        <EmptyState
          icon="analytics"
          title="Analytics appear once you have trades"
          body="Win rate, profit factor, equity curve, breakdowns by setup, session and mistake, and how trades inside the TJR model compare with the rest."
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="primary" icon="plus" onClick={() => router.push('/trades?new=1')}>
                Log trade
              </Button>
              <Button icon="upload" onClick={() => router.push('/trades?import=1')}>
                Import CSV
              </Button>
              <Button
                variant="ghost"
                loading={busy}
                onClick={async () => {
                  setBusy(true);
                  const n = await loadSampleData({ tz: ctx.tz, today: ctx.today, accountId: ctx.account?.id });
                  setBusy(false);
                  toast({ title: `Loaded ${n} sample trades` });
                }}
              >
                Load sample trades
              </Button>
            </div>
          }
        />
      </div>
    );
  }

  const pctRet = ctx.startBalance && !account ? ` · ${st.net >= 0 ? '+' : '−'}${Math.abs((st.net / ctx.startBalance) * 100).toFixed(2)}%` : '';

  return (
    <div className="flex flex-1 flex-col">
      {header}
      {!T.length ? (
        <EmptyState icon="calendar" title={`No trades in ${periodLabel}`} body="Pick a longer period to see your stats." action={<Button onClick={() => setPeriod({ key: 'all' })}>Show all time</Button>} />
      ) : (
        <>
          <StatStrip className="hairline-b">
            <Stat label="Net P&L" value={moneyHeadline(st.net)} tone={st.net > 0 ? 'bull' : st.net < 0 ? 'bear' : undefined} sub={`${st.n} trades · ${st.days.length} days${pctRet}`} />
            <Stat label="Win rate" value={pct(st.wr)} sub={`${st.w}W ${st.l}L${st.scratch ? ` ${st.scratch}BE` : ''}`} />
            <Stat label="Profit factor" value={fmtPf(st.pf, st.n)} tone={st.n ? (st.pf >= 1 ? 'bull' : 'bear') : undefined} sub={`${money(st.aw)} / ${money(st.al)}`} help="Gross profit ÷ gross loss. Sub-line: average win / average loss." />
            <Stat label="Expectancy" value={money(st.exp)} tone={st.exp > 0 ? 'bull' : st.exp < 0 ? 'bear' : undefined} sub={st.ar == null ? 'per trade' : `per trade · ${fmtR(st.ar)} avg`} />
            <Stat label="Max drawdown" value={money(st.dd)} tone={st.dd < 0 ? 'bear' : undefined} sub={st.ddPct != null && !account ? `${st.ddPct < 0 ? '−' : ''}${Math.abs(st.ddPct * 100).toFixed(2)}% of balance` : `peak ${money(st.peak)}`} help="Largest drop from a running peak of the trade-by-trade equity curve." />
            <Stat label="Streak" value={streakLabel(st.cur)} tone={st.cur > 0 ? 'bull' : st.cur < 0 ? 'bear' : undefined} sub={`best ${st.bw}W · worst ${st.bl}L`} />
          </StatStrip>

          <div className="grid grid-cols-1 gap-px bg-line hairline-b xl:grid-cols-[minmax(0,1fr)_300px]">
            <Region title="Equity" meta={periodLabel}>
              <EquityChart
                points={eqPoints}
                fmt={(v) => money(v).replace('.00', '')}
                height={260}
                label="Cumulative P&L by trade"
                idle={
                  <>
                    <span>
                      peak <span className="text-text">{money(st.peak)}</span>
                    </span>
                    <span>
                      max DD <span className="text-bear">{money(st.dd)}</span>
                    </span>
                    <span className="text-faint max-sm:hidden">hover for each trade</span>
                  </>
                }
              />
            </Region>
            <Region title="Performance">
              <dl>
                <KV k="Avg win ÷ avg loss" v={st.winLoss == null ? '—' : st.winLoss.toFixed(2)} />
                <KV k="Largest win" v={money(st.big)} t={tone(st.big)} />
                <KV k="Largest loss" v={money(st.worst)} t={tone(st.worst)} />
                <KV k="Green days" v={`${pct(st.dwr)} of ${st.days.length}`} />
                <KV k="Best day" v={st.bestDay ? `${money(st.bestDay.pnl)} · ${st.bestDay.date.slice(5)}` : '—'} t={tone(st.bestDay?.pnl)} />
                <KV k="Worst day" v={st.worstDay ? `${money(st.worstDay.pnl)} · ${st.worstDay.date.slice(5)}` : '—'} t={tone(st.worstDay?.pnl)} />
                <KV k="Total R" v={st.rCount ? `${fmtR(st.totalR, 1)} over ${st.rCount}` : '—'} />
                <KV k="Avg hold" v={dur(st.hold)} />
                <KV k="Hold: winners / losers" v={`${dur(st.holdWin)} / ${dur(st.holdLoss)}`} />
                <KV k="Fees" v={money(st.fees, false)} />
              </dl>
            </Region>
          </div>

          <Region title="Daily P&L" meta={`${st.days.length} days`} className="hairline-b">
            <DailyBars data={dayBars} fmt={(v) => money(v).replace('.00', '')} label="P&L by day" onSelect={(d) => router.push(`/journal?date=${d}`)} idle={<span>{st.days.length} trading days · {pct(st.dwr)} green</span>} />
          </Region>

          <Region
            title="Model adherence"
            meta={setupsLoading ? 'loading setups' : `${adh.validSetups.length} valid setups detected`}
            actions={
              <Link href="/setups" className="text-12 text-accent hover:underline">
                All setups
              </Link>
            }
            className="hairline-b"
          >
            <AdherencePanel a={adh} tz={ctx.tz} loading={setupsLoading} />
          </Region>

          <div className="grid grid-cols-1 gap-px bg-line md:grid-cols-2 2xl:grid-cols-3">
            <Region title="By setup">
              <BreakdownTable rows={breakdowns.setup} showPf onSelect={(k) => router.push(`/trades?setup=${encodeURIComponent(k === 'Untagged' ? '__none' : k)}`)} />
            </Region>
            <Region title="By session" meta="ET">
              <BreakdownTable rows={breakdowns.session} empty="Add entry times to see sessions." />
            </Region>
            <Region title="By symbol">
              <BreakdownTable rows={breakdowns.symbol} showPf />
            </Region>
            <Region title="Time of day" meta="ET">
              <BreakdownTable rows={breakdowns.hour} limit={14} empty="Add entry times to see this." />
            </Region>
            <Region title="By weekday">
              <BreakdownTable rows={breakdowns.weekday} />
            </Region>
            <Region title="Long vs short">
              <BreakdownTable rows={breakdowns.side} showPf />
            </Region>
            <Region title="Cost of mistakes">
              <BreakdownTable rows={breakdowns.mistakes} empty="No mistakes tagged in this period." onSelect={(k) => router.push(`/trades?mistake=${encodeURIComponent(k)}`)} />
            </Region>
            <Region title="By execution rating">
              <BreakdownTable rows={breakdowns.rating} />
            </Region>
            <div className="hidden bg-bg 2xl:block" />
          </div>
        </>
      )}
    </div>
  );
}
