'use client';
import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import type { EngineSnapshot, Level, Root, SessionWindow, Setup } from '@kz/core';
import { ACTIVE_STAGES } from '@kz/core';
import { Badge, EmptyState, Icon, Skeleton, cn, fmtCountdown, fmtPrice, fmtPts, fmtTime } from '@/components/ui';
import { AlertRow, AlertsEmpty, useAlerts } from '@/components/shell';
import { LEVEL_LABEL } from '@/features/chart/model';
import { SetupCard, StageBadge, DirBadge } from '@/features/setups/SetupCard';
import { STAGE_ORDER, isClosed } from '@/features/setups/meta';
import { etMidnight, sessionsForDay, tradingDate, marketClosed } from './sessions';

/* ───────────── Setup radar ───────────── */

export function SetupRadar({
  setups,
  loading,
  now,
  focusId,
  onFocus,
}: {
  setups: Setup[];
  loading: boolean;
  now: number;
  focusId: string | null;
  onFocus: (s: Setup) => void;
}) {
  const [showClosed, setShowClosed] = useState(true);
  const { active, closed } = useMemo(() => {
    const td = now ? tradingDate(now) : '';
    const active = setups
      .filter((s) => (ACTIVE_STAGES as readonly string[]).includes(s.stage))
      .sort((a, b) => STAGE_ORDER.indexOf(a.stage) - STAGE_ORDER.indexOf(b.stage) || b.score - a.score);
    const closed = setups
      .filter((s) => isClosed(s) && s.closedAt !== undefined && tradingDate(s.closedAt) === td)
      .sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0));
    return { active, closed };
  }, [setups, now]);

  if (loading)
    return (
      <div className="flex flex-col gap-4 p-3" aria-label="Loading setups">
        {[0, 1].map((i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-2.5 w-56" />
            <Skeleton className="h-6 w-full" />
          </div>
        ))}
      </div>
    );

  return (
    <div>
      {active.length === 0 ? (
        <EmptyState
          compact
          icon="setups"
          title="No active setups"
          body="A setup appears here when NQ or ES sweeps a session or day level. It moves to Armed once an MSS leaves an FVG with at least 2R."
        />
      ) : (
        active.map((s) => <SetupCard key={s.id} s={s} now={now} focused={s.id === focusId} onFocus={onFocus} expanded={s.id === focusId} />)
      )}
      {closed.length ? (
        <div>
          <button
            type="button"
            onClick={() => setShowClosed((v) => !v)}
            aria-expanded={showClosed}
            className="flex h-8 w-full items-center gap-1.5 px-3 text-left hairline-b hover:bg-hover"
          >
            <Icon name={showClosed ? 'chevron-down' : 'chevron-right'} size={12} className="text-faint" />
            <span className="label-caps">Closed today</span>
            <span className="num text-11 text-faint">{closed.length}</span>
          </button>
          {showClosed
            ? closed.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => onFocus(s)}
                  className={cn('flex h-8 w-full items-center gap-1.5 px-3 text-left hairline-b hover:bg-hover', s.id === focusId && 'bg-hover')}
                >
                  <span className="num w-10 text-11 text-muted">{fmtTime(s.closedAt)}</span>
                  <span className="num text-12 font-medium">{s.root}</span>
                  <DirBadge s={s} />
                  <span className="min-w-0 flex-1 truncate text-12 text-muted">{LEVEL_LABEL[s.sweep.level.kind]}</span>
                  <StageBadge stage={s.stage} />
                </button>
              ))
            : null}
        </div>
      ) : null}
    </div>
  );
}

/* ───────────── Levels ───────────── */

export function LevelsPanel({ snapshot, root, price }: { snapshot: EngineSnapshot | null; root: Root; price: number | null }) {
  const rows = useMemo(() => {
    if (!snapshot) return null;
    const cutoff = snapshot.asOf - 6 * 3_600_000;
    return snapshot.levels
      .filter((l) => l.root === root && l.kind !== 'SWING_H' && l.kind !== 'SWING_L' && (!l.sweptAt || l.sweptAt > cutoff))
      .map((l) => ({ l, dist: price !== null ? l.price - price : 0 }))
      .sort((a, b) => Math.abs(a.dist) - Math.abs(b.dist));
  }, [snapshot, root, price]);
  if (!rows)
    return (
      <div className="p-3">
        <Skeleton lines={6} />
      </div>
    );
  if (!rows.length)
    return <EmptyState compact icon="layers" title="No levels yet" body="Session and day highs/lows appear once Asia, London and the prior day have bars." />;
  const above = rows.filter((r) => r.dist >= 0).sort((a, b) => b.dist - a.dist);
  const below = rows.filter((r) => r.dist < 0).sort((a, b) => b.dist - a.dist);
  return (
    <table className="w-full text-12">
      <caption className="sr-only">Liquidity levels for {root}, sorted by distance from price</caption>
      <thead>
        <tr className="h-7 hairline-b">
          <th scope="col" className="px-3 text-left text-11 font-medium uppercase tracking-[0.05em] text-muted">Level</th>
          <th scope="col" className="px-3 text-right text-11 font-medium uppercase tracking-[0.05em] text-muted">Price</th>
          <th scope="col" className="px-3 text-right text-11 font-medium uppercase tracking-[0.05em] text-muted">Dist</th>
        </tr>
      </thead>
      <tbody>
        {above.map((r) => (
          <LevelRow key={r.l.id} l={r.l} dist={r.dist} />
        ))}
        <tr className="h-7 bg-hover">
          <td className="px-3 text-11 text-muted">Price</td>
          <td className="num px-3 text-right font-medium">{fmtPrice(price)}</td>
          <td />
        </tr>
        {below.map((r) => (
          <LevelRow key={r.l.id} l={r.l} dist={r.dist} />
        ))}
      </tbody>
    </table>
  );
}

function LevelRow({ l, dist }: { l: Level; dist: number }) {
  const swept = l.sweptAt !== undefined;
  return (
    <tr className="h-7 hairline-b">
      <td className="px-3">
        <span className="flex items-center gap-1.5">
          <span className={cn('num', swept ? 'text-faint line-through' : l.side === 'none' ? 'text-muted' : 'text-text')}>{LEVEL_LABEL[l.kind]}</span>
          {swept ? <span className="num text-11 text-faint">swept {fmtTime(l.sweptAt)}</span> : null}
        </span>
      </td>
      <td className={cn('num px-3 text-right', swept ? 'text-faint' : 'text-text')}>{fmtPrice(l.price)}</td>
      <td className="num px-3 text-right text-muted">{fmtPts(dist)}</td>
    </tr>
  );
}

/* ───────────── Session clock ───────────── */

export function SessionClock({ now, sessions, horizontal }: { now: number; sessions: SessionWindow[]; horizontal?: boolean }) {
  const day = useMemo(() => {
    if (!now) return null;
    // Trading day 18:00 ET (prior evening) → 17:00 ET.
    let start = etMidnight(now) - 6 * 3_600_000;
    if (now >= start + 24 * 3_600_000) start += 24 * 3_600_000;
    const end = start + 23 * 3_600_000;
    const list = [...sessionsForDay(start, sessions), ...sessionsForDay(start + 24 * 3_600_000, sessions)]
      .filter((s) => s.end > start && s.start < end)
      .filter((s, i, a) => a.findIndex((x) => x.name === s.name && x.start === s.start) === i);
    return { start, end, list };
  }, [now, sessions]);
  if (!day) return <Skeleton className="m-3 h-10" />;
  const span = day.end - day.start;
  const pos = (t: number) => `${Math.max(0, Math.min(100, ((t - day.start) / span) * 100))}%`;
  const closed = marketClosed(now);
  const ticks = [18, 20, 22, 0, 2, 4, 6, 8, 10, 12, 14, 16];
  const timeline = (
    <div className="relative h-9" role="img" aria-label="Killzone timeline for today, 18:00 to 17:00 ET">
      <div className="absolute inset-x-0 top-0 h-5 rounded-[3px] bg-raised/60" />
      {day.list.filter((s) => s.name !== 'nyPre').map((s) => (
        <div
          key={`${s.name}${s.start}`}
          className={cn(
            'absolute top-0 flex h-5 items-center overflow-hidden rounded-[2px] px-1',
            s.killzone ? 'border border-line-strong bg-band' : 'bg-transparent',
            s.start <= now && now < s.end && 'border-text/60',
          )}
          style={{ left: pos(s.start), width: `calc(${pos(s.end)} - ${pos(s.start)})` }}
          title={`${s.label} ${fmtTime(s.start)}–${fmtTime(s.end)}`}
        >
          <span className={cn('truncate text-[10px] leading-none', s.killzone ? 'text-text' : 'text-faint')}>{s.label}</span>
        </div>
      ))}
      {ticks.map((h, i) => {
        const t = day.start + i * 2 * 3_600_000;
        return (
          <span key={h} className="num absolute top-6 -translate-x-1/2 text-[10px] text-faint" style={{ left: pos(t) }}>
            {String(h).padStart(2, '0')}
          </span>
        );
      })}
      <span aria-hidden className="absolute -top-0.5 h-6 w-[2px] -translate-x-1/2 rounded-full bg-accent" style={{ left: pos(now) }} />
    </div>
  );
  if (horizontal) return <div className="px-3 pb-1.5 pt-2">{timeline}</div>;
  return (
    <div className="p-3">
      {timeline}
      <ul className="mt-3">
        {day.list
          .filter((s) => s.name !== 'nyPre')
          .map((s) => {
            const live = s.start <= now && now < s.end;
            const done = now >= s.end;
            return (
              <li key={`${s.name}${s.start}`} className="flex h-8 items-center gap-2 text-12 hairline-b last:shadow-none">
                <span className={cn('h-1.5 w-1.5 rounded-full', live ? 'animate-pulse-soft bg-text' : done ? 'bg-line-strong' : 'border border-line-strong')} />
                <span className={cn('w-20', done ? 'text-faint' : 'text-text', live && 'font-medium')}>{s.label}</span>
                {s.killzone ? <Badge className="px-1">KZ</Badge> : <span className="w-[26px]" />}
                <span className="num text-muted">
                  {fmtTime(s.start)}–{fmtTime(s.end)}
                </span>
                <span className="num ml-auto text-right">
                  {closed ? (
                    <span className="text-faint">—</span>
                  ) : live ? (
                    <span>{fmtCountdown(s.end - now)} left</span>
                  ) : done ? (
                    <span className="text-faint">done</span>
                  ) : (
                    <span className="text-muted">in {fmtCountdown(s.start - now)}</span>
                  )}
                </span>
              </li>
            );
          })}
      </ul>
    </div>
  );
}

/* ───────────── Alerts feed ───────────── */

export function AlertsFeed({ now, setups, onSelectSetup }: { now: number; setups: Setup[]; onSelectSetup: (id: string) => void }) {
  const alerts = useAlerts();
  const byId = useMemo(() => new Map(setups.map((s) => [s.id, s])), [setups]);
  const initial = useRef<Set<string> | null>(null);
  if (initial.current === null && alerts.length) initial.current = new Set(alerts.map((a) => a.id));
  if (!alerts.length) return <AlertsEmpty />;
  return (
    <div>
      {alerts.slice(0, 40).map((a) => (
        <AlertRow
          key={a.id}
          alert={a}
          setup={a.setupId ? byId.get(a.setupId) : null}
          now={now}
          compact
          isNew={!!initial.current && !initial.current.has(a.id)}
          onSelect={a.setupId ? () => onSelectSetup(a.setupId!) : undefined}
        />
      ))}
      <Link href="/setups" className="flex h-9 items-center justify-center text-12 text-muted hover:text-text">
        All setups
      </Link>
    </div>
  );
}
