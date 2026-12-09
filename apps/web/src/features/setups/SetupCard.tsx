'use client';
import type { Setup } from '@kz/core';
import { Badge, Icon, Meter, QualityBadge, Tooltip, cn, fmtAgo, fmtPrice, fmtTime } from '@/components/ui';
import { STAGE_META, setupStory } from './meta';

export function StageBadge({ stage }: { stage: Setup['stage'] }) {
  const m = STAGE_META[stage];
  return (
    <Tooltip wide content={m.help}>
      <span tabIndex={-1} className="inline-flex">
        <Badge tone={m.tone} dot={m.pulse ? 'pulse' : stage === 'armed' || stage === 'shifted'}>
          {m.label}
        </Badge>
      </span>
    </Tooltip>
  );
}

export function DirBadge({ s }: { s: Pick<Setup, 'direction'> }) {
  return (
    <Badge mono tone={s.direction === 'long' ? 'bull' : 'bear'}>
      {s.direction === 'long' ? 'Long' : 'Short'}
    </Badge>
  );
}

/** TJR checklist from scoreBreakdown. */
export function Checklist({ s, dense }: { s: Setup; dense?: boolean }) {
  if (!s.scoreBreakdown.length) return <p className="text-12 text-muted">No score breakdown for this setup.</p>;
  return (
    <ul className={cn('grid gap-x-4', dense ? 'gap-y-1 sm:grid-cols-2' : 'gap-y-1.5')}>
      {s.scoreBreakdown.map((it) => (
        <li key={it.key} className="flex items-center gap-2 text-12">
          <span
            aria-hidden
            className={cn(
              'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-[3px] border',
              it.ok ? 'border-transparent bg-text text-bg' : 'border-line-strong text-faint',
            )}
          >
            {it.ok ? <Icon name="check" size={10} strokeWidth={2.25} /> : null}
          </span>
          <span className={cn('min-w-0 flex-1 truncate', it.ok ? 'text-text' : 'text-muted')}>
            <span className="sr-only">{it.ok ? 'Met: ' : 'Not met: '}</span>
            {it.label}
          </span>
          <span className="num shrink-0 text-11 text-faint">
            {it.points}/{it.max}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function NumGrid({ s }: { s: Setup }) {
  const risk = s.entry !== undefined && s.stop !== undefined ? Math.abs(s.entry - s.stop) : null;
  const cells: [string, string, string?][] = [
    ['Entry', fmtPrice(s.entry)],
    ['Stop', fmtPrice(s.stop), 'text-bear'],
    ['T1', fmtPrice(s.targets[0]?.price), 'text-bull'],
    ['R:R', s.rr ? s.rr.toFixed(1) : '—'],
  ];
  return (
    <dl className="grid grid-cols-4 gap-2">
      {cells.map(([k, v, cls]) => (
        <div key={k} className="min-w-0">
          <dt className="text-[10.5px] uppercase tracking-[0.05em] text-faint">{k}</dt>
          <dd className={cn('num truncate text-12', v === '—' ? 'text-faint' : cls ?? 'text-text')}>{v}</dd>
        </div>
      ))}
      {risk !== null ? <span className="sr-only">Risk {risk} points</span> : null}
    </dl>
  );
}

export interface SetupCardProps {
  s: Setup;
  now: number;
  focused?: boolean;
  onFocus?: (s: Setup) => void;
  /** Show the checklist (focused card in the radar). */
  expanded?: boolean;
}

/** One setup in the radar: hairline row, not a floating card. Click focuses it on the chart. */
export function SetupCard({ s, now, focused, onFocus, expanded }: SetupCardProps) {
  return (
    <div
      className={cn(
        'relative hairline-b transition-colors duration-[var(--dur)]',
        focused ? 'bg-hover' : 'hover:bg-hover',
      )}
    >
      {focused ? <span aria-hidden className="absolute inset-y-0 left-0 w-[2px] bg-accent" /> : null}
      <button
        type="button"
        onClick={() => onFocus?.(s)}
        aria-pressed={focused}
        aria-label={`${s.root} ${s.direction} setup, ${STAGE_META[s.stage].label}, score ${s.score}. Focus on chart`}
        className="block w-full px-3 pb-2.5 pt-2 text-left"
      >
        <div className="flex items-center gap-1.5">
          <span className="num text-12 font-semibold">{s.root}</span>
          <DirBadge s={s} />
          <StageBadge stage={s.stage} />
          <span className="num ml-auto text-11 text-faint" title={fmtTime(s.createdAt)}>
            {now ? fmtAgo(s.updatedAt, now) : fmtTime(s.updatedAt)}
          </span>
        </div>
        <p className="mt-1.5 truncate text-12 text-muted">
          {setupStory(s)}
          <span className="text-faint"> · {s.tf}</span>
        </p>
        <div className="mt-2">
          <NumGrid s={s} />
        </div>
        <div className="mt-2 flex items-center gap-2">
          <span className="text-[10.5px] uppercase tracking-[0.05em] text-faint">Score</span>
          <Meter value={s.score} max={100} size="xs" tone={s.score >= 70 ? 'text' : 'warn'} className="flex-1" label="Setup score" />
          <span className="num w-6 text-right text-12 font-medium">{s.score}</span>
          <QualityBadge quality={s.quality} compact noTooltip />
        </div>
      </button>
      {expanded ? (
        <div className="px-3 pb-3">
          <div className="rounded-ctl border border-line bg-bg p-2.5">
            <Checklist s={s} />
          </div>
        </div>
      ) : null}
    </div>
  );
}
