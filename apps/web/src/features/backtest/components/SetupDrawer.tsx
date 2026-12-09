'use client';
import Link from 'next/link';
import type { BacktestTrade, Setup } from '@kz/core';
import { Badge, Drawer, Icon, IconButton, cn, fmtTime } from '@/components/ui';
import { fmtPrice, fmtR, money } from '@/features/trades/lib/format';

const STAGE_TONE: Record<string, 'bull' | 'bear' | 'muted' | 'accent' | 'neutral'> = { won: 'bull', lost: 'bear', invalidated: 'muted', expired: 'muted', triggered: 'accent', armed: 'neutral' };

/** Inline setup detail for backtest results: levels, score checklist, stage timeline, simulated trade. */
export function SetupDrawer({ setup, trade, order, onNavigate, onClose }: { setup: Setup | null; trade?: BacktestTrade; order: string[]; onNavigate: (id: string) => void; onClose: () => void }) {
  if (!setup) return null;
  const s = setup;
  const ix = order.indexOf(s.id);
  const prev = ix > 0 ? order[ix - 1] : null;
  const next = ix >= 0 && ix < order.length - 1 ? order[ix + 1] : null;
  const cells: [string, string][] = [
    ['Entry', fmtPrice(s.entry, s.root)],
    ['Stop', fmtPrice(s.stop, s.root)],
    ['Target 1', fmtPrice(s.targets[0]?.price, s.root)],
    ['Planned R:R', s.rr != null ? s.rr.toFixed(2) : '—'],
    ['Zone', s.entryZone ? `${s.entryZone.kind} ${fmtPrice(s.entryZone.bottom, s.root)}–${fmtPrice(s.entryZone.top, s.root)}` : '—'],
    ['Session', s.session ?? '—'],
    ['Bias', s.bias],
    ['SMT', s.smt ? `${s.smt.leader} led` : 'none'],
    ['MFE / MAE', s.mfe != null ? `${fmtPrice(s.mfe, s.root)} / ${fmtPrice(s.mae ?? 0, s.root)}` : '—'],
  ];
  return (
    <Drawer
      open
      onClose={onClose}
      width={460}
      title={<span className="num">{s.root} {s.direction === 'long' ? 'long' : 'short'}</span>}
      meta={
        <>
          <Badge tone={STAGE_TONE[s.stage] ?? 'muted'}>{s.stage}</Badge>
          <Badge mono>{s.score}</Badge>
        </>
      }
      actions={
        <>
          <IconButton icon="chevron-up" label="Previous setup" disabled={!prev} onClick={() => prev && onNavigate(prev)} />
          <IconButton icon="chevron-down" label="Next setup" disabled={!next} onClick={() => next && onNavigate(next)} />
        </>
      }
      footer={
        <Link href={`/setups/${encodeURIComponent(s.id)}`} className="ml-auto inline-flex items-center gap-1 text-12 text-accent hover:underline">
          Open setup page <Icon name="external" size={12} />
        </Link>
      }
    >
      <div className="flex items-end justify-between gap-3 px-4 py-3 hairline-b">
        <div>
          <p className="text-13">
            {s.sweep.level.kind.replace('_', ' ')} sweep <span className="num text-muted">@ {fmtPrice(s.sweep.level.price, s.root)}</span>
          </p>
          <p className="num text-12 text-muted">
            {s.tradingDate ?? ''} {fmtTime(s.sweep.t)} ET · {s.tf}
          </p>
        </div>
        {trade ? (
          <div className="text-right">
            <p className={cn('num text-20 font-medium', trade.r > 0 ? 'text-bull' : 'text-bear')}>{fmtR(trade.r)}</p>
            <p className="num text-12 text-muted">{money(trade.pnl)}</p>
          </div>
        ) : null}
      </div>
      <dl className="grid grid-cols-3 gap-px bg-line">
        {cells.map(([k, v]) => (
          <div key={k} className="flex flex-col gap-0.5 bg-panel px-4 py-2">
            <dt className="label-caps">{k}</dt>
            <dd className="num truncate text-12">{v}</dd>
          </div>
        ))}
      </dl>
      <section className="hairline-t">
        <h3 className="label-caps px-4 pb-1 pt-3">Checklist</h3>
        <ul className="pb-2">
          {s.scoreBreakdown.map((it) => (
            <li key={it.key} className="flex h-7 items-center gap-2 px-4 text-12">
              <Icon name={it.ok ? 'check' : 'x'} size={14} className={it.ok ? 'text-text' : 'text-faint'} />
              <span className={cn('flex-1', !it.ok && 'text-muted')}>{it.label}</span>
              <span className="num text-muted">
                {it.points}/{it.max}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className="hairline-t">
        <h3 className="label-caps px-4 pb-1 pt-3">Timeline (ET)</h3>
        <ol className="pb-3">
          {s.events.map((e, i) => (
            <li key={i} className="flex items-start gap-2 px-4 py-1 text-12">
              <span className="num w-10 shrink-0 text-muted">{fmtTime(e.t)}</span>
              <Badge tone={STAGE_TONE[e.stage] ?? 'muted'}>{e.stage}</Badge>
              <span className="min-w-0 flex-1 text-muted">
                {e.note}
                {e.price != null ? <span className="num"> · {fmtPrice(e.price, s.root)}</span> : null}
              </span>
            </li>
          ))}
        </ol>
      </section>
    </Drawer>
  );
}
