'use client';
import Link from 'next/link';
import type { Alert, AlertKind, Setup } from '@kz/core';
import { Badge, Dot, EmptyState, QualityBadge, cn, fmtAgo, fmtPrice, fmtTime, type Tone } from '@/components/ui';

export const ALERT_KIND_LABEL: Record<AlertKind, string> = {
  sweep: 'Sweep',
  shift: 'MSS',
  armed: 'Armed',
  trigger: 'Trigger',
  outcome: 'Outcome',
  invalidated: 'Invalid',
  level: 'Level',
  risk: 'Risk',
  system: 'System',
};

/** Tone for an alert: direction for setup alerts, outcome colour for results, warn for risk. */
export function alertTone(a: Alert, setup?: Setup | null): Tone {
  if (a.kind === 'risk') return 'warn';
  if (a.kind === 'outcome') {
    const s = setup?.stage;
    if (s === 'won' || /\bwon\b|target/i.test(a.title)) return 'bull';
    if (s === 'lost' || /\blost\b|stop/i.test(a.title)) return 'bear';
    return 'muted';
  }
  if (a.kind === 'invalidated' || a.kind === 'system' || a.kind === 'level') return 'muted';
  if (setup) return setup.direction === 'long' ? 'bull' : 'bear';
  if (/\blong\b/i.test(a.title)) return 'bull';
  if (/\bshort\b/i.test(a.title)) return 'bear';
  return 'neutral';
}

/** Alert titles often start with the root ("NQ short armed"); we show the root separately. */
export function alertTitle(a: Alert): string {
  return a.root && a.title.startsWith(`${a.root} `) ? a.title.slice(a.root.length + 1).replace(/^./, (c) => c.toUpperCase()) : a.title;
}

export interface AlertRowProps {
  alert: Alert;
  setup?: Setup | null;
  now: number;
  onSelect?: (a: Alert) => void;
  compact?: boolean;
  isNew?: boolean;
}

export function AlertRow({ alert: a, setup, now, onSelect, compact, isNew }: AlertRowProps) {
  const tone = alertTone(a, setup);
  const unread = !a.readAt;
  const body = (
    <>
      <span className="flex w-11 shrink-0 flex-col items-start gap-1 pt-px">
        <span className="num text-11 text-muted">{fmtTime(a.t)}</span>
        {unread ? <Dot tone="accent" /> : null}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <Badge tone={tone === 'neutral' ? 'muted' : tone} className="px-1">
            {ALERT_KIND_LABEL[a.kind]}
          </Badge>
          {a.root ? <span className="num text-11 font-medium text-muted">{a.root}</span> : null}
          <span className="ml-auto flex items-center gap-1.5">
            {a.price !== undefined ? <span className="num text-12 text-text">{fmtPrice(a.price)}</span> : null}
          </span>
        </span>
        <span className={cn('mt-1 block truncate text-13', unread ? 'font-medium text-text' : 'text-text')}>{alertTitle(a)}</span>
        {!compact && a.body ? <span className="mt-0.5 line-clamp-2 block text-12 text-muted">{a.body}</span> : null}
        <span className="mt-1 flex items-center gap-2 text-11 text-faint">
          <QualityBadge quality={a.quality} compact noTooltip />
          <span className="num">{now ? fmtAgo(a.t, now) : ''}</span>
        </span>
      </span>
    </>
  );
  const cls = cn(
    'flex w-full gap-2.5 px-3 py-2.5 text-left hairline-b transition-colors duration-[var(--dur)]',
    (onSelect || a.setupId) && 'hover:bg-hover',
    isNew && 'animate-in-slide',
  );
  if (onSelect)
    return (
      <button type="button" className={cls} onClick={() => onSelect(a)}>
        {body}
      </button>
    );
  if (a.setupId)
    return (
      <Link href={`/setups/${encodeURIComponent(a.setupId)}`} className={cls}>
        {body}
      </Link>
    );
  return <div className={cls}>{body}</div>;
}

export function AlertsEmpty() {
  return (
    <EmptyState
      compact
      icon="bell"
      title="No alerts yet"
      body="Sweeps, shifts, armed entries and triggers on NQ and ES land here as they happen. Push and sound are set in Account."
    />
  );
}
