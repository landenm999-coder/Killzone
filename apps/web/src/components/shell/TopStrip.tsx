'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Bias, Root } from '@kz/core';
import {
  Button,
  Delta,
  Drawer,
  Icon,
  IconButton,
  Meter,
  Price,
  QualityBadge,
  Skeleton,
  Tooltip,
  cn,
  fmtCountdown,
  fmtMoney,
  fmtTime,
} from '@/components/ui';
import { useNow } from '@/hooks/useNow';
import * as live from '@/lib/live';
import { currentSession, nextKillzone, marketClosed, SESSION_SHORT } from '@/features/desk/sessions';
import { useInstrument } from './instrument';
import { AlertRow, AlertsEmpty } from './AlertList';
import { markRead, useAlerts, useDayRisk, useQuote, useSessions, useSnapshot } from './runtime';

function Cell({ children, className, label }: { children: React.ReactNode; className?: string; label?: string }) {
  return (
    <div className={cn('flex h-full shrink-0 items-center gap-2 px-3', className)} aria-label={label}>
      {children}
    </div>
  );
}

function Sep() {
  return <span aria-hidden className="h-5 w-px shrink-0 bg-line" />;
}

function QuoteCell({ root }: { root: Root }) {
  const q = useQuote(root);
  const { root: selRoot, setSymbol } = useInstrument();
  const active = selRoot === root;
  const chg = q.last && q.prevClose ? q.last.c - q.prevClose : null;
  const pct = chg !== null && q.prevClose ? (chg / q.prevClose) * 100 : null;
  return (
    <button
      type="button"
      onClick={() => setSymbol(root)}
      aria-pressed={active}
      aria-label={`${root} ${q.last ? q.last.c.toFixed(2) : 'loading'}. Show on chart`}
      className={cn(
        'group relative flex h-full shrink-0 items-center gap-1.5 px-2.5 text-left sm:gap-2 sm:px-3 transition-colors duration-[var(--dur)] hover:bg-hover',
      )}
    >
      <span aria-hidden className={cn('absolute inset-x-3 bottom-0 h-[2px] rounded-t-full bg-text transition-opacity', active ? 'opacity-100' : 'opacity-0')} />
      <span className={cn('num text-12 font-semibold', active ? 'text-text' : 'text-muted')}>{root}</span>
      {q.ready && q.last ? (
        <>
          <Price value={q.last.c} size={13} className="font-medium" />
          <span className="hidden items-baseline gap-1.5 lg:flex">
            <Delta value={chg} size={12} />
            <Delta value={pct} unit="pct" size={11} className="opacity-80" />
          </span>
          <QualityBadge quality={q.quality} compact noTooltip className="max-sm:hidden" />
          <QualityBadge quality={q.quality} dotOnly noTooltip className="sm:hidden" />
        </>
      ) : (
        <Skeleton className="h-3 w-24" />
      )}
    </button>
  );
}

const biasMeta: Record<Bias, { glyph: string; cls: string; word: string }> = {
  bull: { glyph: '▲', cls: 'text-bull', word: 'Bull' },
  bear: { glyph: '▼', cls: 'text-bear', word: 'Bear' },
  neutral: { glyph: '–', cls: 'text-muted', word: 'Neutral' },
};

function BiasCell() {
  const snap = useSnapshot();
  return (
    <Tooltip wide content="Higher-timeframe bias from 1h/4h structure and the draw on liquidity (nearest untaken PDH/PDL/PWH/PWL).">
      <div tabIndex={0} className="flex h-full shrink-0 cursor-default items-center gap-2.5 px-3" aria-label="HTF bias">
        <span className="label-caps">Bias</span>
        {(['NQ', 'ES'] as Root[]).map((r) => {
          const b = snap?.bias?.[r];
          const m = b ? biasMeta[b] : null;
          return (
            <span key={r} className="num flex items-center gap-1 text-12">
              <span className="text-muted">{r}</span>
              {m ? (
                <span className={cn('font-medium', m.cls)}>
                  <span aria-hidden className="mr-1 text-[9px]">{m.glyph}</span>
                  {m.word}
                </span>
              ) : (
                <span className="text-faint">—</span>
              )}
            </span>
          );
        })}
      </div>
    </Tooltip>
  );
}

function SessionCell({ compact }: { compact?: boolean }) {
  const now = useNow(1000);
  const sessions = useSessions();
  if (!now) return <Skeleton className="mx-3 h-3 w-32" />;
  const cur = currentSession(now, sessions);
  const next = nextKillzone(now, sessions);
  const closed = marketClosed(now);
  return (
    <div className="flex h-full shrink-0 items-center gap-2.5 px-3">
      {!compact ? <span className="num text-12 text-muted">{fmtTime(now, { seconds: true })} ET</span> : null}
      {closed ? (
        <span className="text-12 text-muted">Market closed</span>
      ) : cur ? (
        <span className="flex items-center gap-1.5 text-12">
          <span aria-hidden className={cn('h-1.5 w-1.5 rounded-full', cur.killzone ? 'animate-pulse-soft bg-text' : 'bg-faint')} />
          <span className="font-medium">{compact ? SESSION_SHORT[cur.name] : cur.label}</span>
          <span className="num text-muted">{fmtCountdown(cur.end - now)}</span>
        </span>
      ) : next ? (
        <span className="flex items-center gap-1.5 text-12 text-muted">
          {compact ? null : <span>Next</span>}
          <span className="font-medium text-text">{compact ? SESSION_SHORT[next.name] : next.label}</span>
          <span className="num">{fmtCountdown(next.start - now)}</span>
        </span>
      ) : null}
    </div>
  );
}

function DayCell() {
  const now = useNow(60_000);
  const risk = useDayRisk(now || 0);
  const used = risk.limit ? Math.max(0, -risk.pnl) : 0;
  return (
    <Tooltip
      wide
      content={
        risk.limit
          ? `Today's P&L across ${risk.count} trade${risk.count === 1 ? '' : 's'} on ${risk.account?.name ?? 'the active account'}. Daily loss limit ${fmtMoney(risk.limit, { signed: false })}; ${fmtMoney(Math.max(0, risk.limit - used), { signed: false })} left.`
          : 'Today’s P&L. Set a daily loss limit on the account page to track it here.'
      }
    >
      <Link href="/journal" className="flex h-full shrink-0 items-center gap-2.5 px-3 hover:bg-hover">
        <span className="label-caps">Today</span>
        <Delta value={risk.pnl} unit="money" size={13} className="font-medium" />
        {risk.limit ? (
          <span className="hidden w-24 xl:block">
            <Meter value={used} max={risk.limit} tone="auto-risk" size="xs" label="Daily loss limit used" />
          </span>
        ) : null}
        {risk.limit ? (
          <span className="num hidden text-11 text-faint xl:inline">/ {fmtMoney(-risk.limit, { signed: true })}</span>
        ) : null}
      </Link>
    </Tooltip>
  );
}

function ReplayChip() {
  const [info, setInfo] = useState<ReturnType<typeof live.replayInfo>>(null);
  useEffect(() => {
    const id = setInterval(() => setInfo(live.replayInfo()), 1000);
    setInfo(live.replayInfo());
    return () => clearInterval(id);
  }, []);
  if (!info) return null;
  return (
    <Tooltip
      wide
      content={`Demo mode: replaying ${info.label} at ${info.speed}× with no accounts connected. Prices, setups and alerts are not live.`}
    >
      <button
        type="button"
        onClick={() => live.restartReplay()}
        className="num hidden h-6 items-center gap-1.5 rounded-ctl border border-line px-2 text-11 text-muted hover:border-line-strong hover:text-text sm:flex"
        aria-label="Demo replay. Restart from 08:45 ET"
      >
        <Icon name="backtest" size={12} />
        DEMO {info.speed}×
      </button>
    </Tooltip>
  );
}

function Bell() {
  const all = useAlerts();
  const snap = useSnapshot();
  const now = useNow(30_000);
  const [open, setOpen] = useState(false);
  const unread = all.filter((a) => !a.readAt);
  const setups = new Map((snap?.setups ?? []).map((s) => [s.id, s]));
  return (
    <>
      <IconButton icon="bell" label={`Alerts${unread.length ? `, ${unread.length} unread` : ''}`} badge={unread.length} onClick={() => setOpen(true)} />
      <Drawer
        open={open}
        onClose={() => setOpen(false)}
        title="Alerts"
        meta={<span className="num text-12 text-muted">{unread.length} unread</span>}
        actions={
          unread.length ? (
            <Button size="sm" variant="ghost" onClick={() => markRead(unread.map((a) => a.id))}>
              Mark all read
            </Button>
          ) : null
        }
        width={420}
      >
        {all.length === 0 ? (
          <AlertsEmpty />
        ) : (
          <div onClick={() => setOpen(false)}>
            {all.slice(0, 100).map((a) => (
              <AlertRow key={a.id} alert={a} setup={a.setupId ? setups.get(a.setupId) : null} now={now} />
            ))}
          </div>
        )}
      </Drawer>
    </>
  );
}

/** 44px strip across the top: quotes, bias, session clock, today's P&L, alerts. */
export function TopStrip() {
  return (
    <header className="sticky top-0 z-30 flex h-11 items-stretch border-b border-line bg-panel">
      <div className="no-scrollbar flex min-w-0 flex-1 items-center overflow-x-auto">
        <QuoteCell root="NQ" />
        <Sep />
        <QuoteCell root="ES" />
        <Sep />
        <div className="hidden h-full items-center lg:flex">
          <BiasCell />
          <Sep />
        </div>
        <div className="hidden h-full items-center sm:flex">
          <SessionCell />
        </div>
        <div className="flex h-full items-center sm:hidden">
          <SessionCell compact />
        </div>
        <Sep />
        <DayCell />
      </div>
      <div className="flex shrink-0 items-center gap-2 pl-2 pr-2 sm:pr-3">
        <ReplayChip />
        <Bell />
      </div>
    </header>
  );
}
