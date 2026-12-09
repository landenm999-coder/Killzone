'use client';
import Link from 'next/link';
import { useEffect } from 'react';
import type { Account } from '@kz/core';
import { Badge, Button, Drawer, IconButton, cn, toast } from '@/components/ui';
import type { CalcTrade } from '../lib/calc';
import { isSample } from '../lib/constants';
import { dur, fmtPoints, fmtPrice, fmtR, money, signedPoints, tone } from '../lib/format';
import { symbolRoot } from '../lib/instruments';
import { longDate } from '../lib/time';
import { deleteTrade } from '../store';
import { RatingBars } from './RatingInput';
import { ScreenshotGallery } from './Screenshots';

export interface TradeDrawerProps {
  trade: CalcTrade | null;
  /** Ordered ids for prev/next (the current table order). */
  order: string[];
  onNavigate: (id: string) => void;
  onClose: () => void;
  onEdit: (t: CalcTrade) => void;
  accounts?: Account[];
  /** Setup the trade matched (via setupId or time/side/root), if any. */
  matchedSetupId?: string | null;
  matchedVia?: 'linked' | 'matched' | null;
}

const SOURCE_LABEL: Record<string, string> = { manual: 'Manual', screenshot: 'Screenshot', csv: 'CSV import', broker: 'Broker', setup: 'From setup' };

export function TradeDrawer({ trade, order, onNavigate, onClose, onEdit, accounts, matchedSetupId, matchedVia }: TradeDrawerProps) {
  const ix = trade ? order.indexOf(trade.id) : -1;
  const prev = ix > 0 ? order[ix - 1] : null;
  const next = ix >= 0 && ix < order.length - 1 ? order[ix + 1] : null;

  // J/K or arrows to step through trades while the drawer is open.
  useEffect(() => {
    if (!trade) return;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (el && /INPUT|TEXTAREA|SELECT/.test(el.tagName)) return;
      if ((e.key === 'ArrowUp' || e.key === 'k') && prev) { e.preventDefault(); onNavigate(prev); }
      if ((e.key === 'ArrowDown' || e.key === 'j') && next) { e.preventDefault(); onNavigate(next); }
      if (e.key === 'e') { e.preventDefault(); onEdit(trade); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [trade, prev, next, onNavigate, onEdit]);

  if (!trade) return null;
  const t = trade;
  const pts = signedPoints(t.entry, t.exit, t.side);
  const acct = accounts?.find((a) => a.id === t.accountId);

  async function remove() {
    const target = t;
    onClose();
    try {
      const undo = await deleteTrade(target.id);
      toast({ title: `Deleted ${symbolRoot(target.symbol)} trade`, body: `${target.date} · ${money(target.pnl)}`, action: { label: 'Undo', onClick: () => void undo() } });
    } catch (e) {
      toast({ title: 'Couldn’t delete the trade', body: e instanceof Error ? e.message : undefined, tone: 'bear' });
    }
  }

  const cells: [string, string, string?][] = [
    ['Contracts', String(t.qty)],
    ['Entry', fmtPrice(t.entry, t.symbol)],
    ['Exit', fmtPrice(t.exit, t.symbol)],
    ['Stop', t.stop ? fmtPrice(t.stop, t.symbol) : '—'],
    ['Move', `${pts > 0 ? '+' : pts < 0 ? '−' : ''}${fmtPoints(pts, t.symbol)}`],
    ['R multiple', fmtR(t.r)],
    ['Risk', t.risk ? money(t.risk, false) : '—'],
    ['Hold', dur(t.hold)],
    ['Gross', money(t.gross)],
    ['Fees', money(+(t.fees ?? 0), false)],
    ['Point value', `$${t.mult}`],
    ['Account', acct?.name ?? (t.accountId ? t.accountId : '—')],
  ];

  return (
    <Drawer
      open
      onClose={onClose}
      width={480}
      title={<span className="num">{t.symbol}</span>}
      meta={
        <>
          <Badge tone={t.side === 'Long' ? 'bull' : 'bear'} mono>
            {t.side.toUpperCase()}
          </Badge>
          {isSample(t) ? <Badge>Sample</Badge> : null}
        </>
      }
      actions={
        <>
          <IconButton icon="chevron-up" label="Previous trade (K)" disabled={!prev} onClick={() => prev && onNavigate(prev)} />
          <IconButton icon="chevron-down" label="Next trade (J)" disabled={!next} onClick={() => next && onNavigate(next)} />
        </>
      }
      footer={
        <>
          <Button variant="danger" icon="trash" onClick={remove}>
            Delete
          </Button>
          <span className="num ml-auto text-11 text-faint">{ix >= 0 ? `${ix + 1} of ${order.length}` : ''}</span>
          <Button variant="primary" icon="edit" shortcut="E" onClick={() => onEdit(t)}>
            Edit
          </Button>
        </>
      }
    >
      <div className="flex items-end justify-between gap-3 px-4 pb-3 pt-3 hairline-b">
        <div className="min-w-0">
          <p className="text-13 text-text">{longDate(t.date)}</p>
          <p className="num text-12 text-muted">
            {t.time ? `${t.time}${t.exitTime ? ' → ' + t.exitTime : ''}` : 'No times'}
            {t.source ? <span className="text-faint"> · {SOURCE_LABEL[t.source] ?? t.source}</span> : null}
          </p>
        </div>
        <div className="text-right">
          <p className={cn('num text-28 font-medium leading-none tracking-[-0.02em]', tone(t.pnl) === 'pos' && 'text-bull', tone(t.pnl) === 'neg' && 'text-bear')}>{money(t.pnl)}</p>
          <p className="num mt-1 text-12 text-muted">{t.r != null ? fmtR(t.r) : 'No stop · no R'}</p>
        </div>
      </div>

      <dl className="grid grid-cols-2 gap-px bg-line sm:grid-cols-3">
        {cells.map(([k, v]) => (
          <div key={k} className="flex flex-col gap-0.5 bg-panel px-4 py-2">
            <dt className="label-caps">{k}</dt>
            <dd className="num truncate text-13">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-col gap-3 px-4 py-3 hairline-t">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="label-caps mr-1 w-20 shrink-0">Setup</span>
          {t.setupTag ? <Badge tone="neutral">{t.setupTag}</Badge> : <span className="text-12 text-faint">Untagged</span>}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="label-caps mr-1 w-20 shrink-0">Model</span>
          {matchedSetupId ? (
            <>
              <Badge tone="accent">{matchedVia === 'linked' ? 'Linked setup' : 'Matched setup'}</Badge>
              <Link href={`/setups/${encodeURIComponent(matchedSetupId)}`} className="num truncate text-12 text-accent hover:underline">
                {matchedSetupId}
              </Link>
            </>
          ) : (
            <span className="text-12 text-muted">Outside the model (no detected setup at this time)</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="label-caps mr-1 w-20 shrink-0">Mistakes</span>
          {t.mistakes?.length ? t.mistakes.map((m) => <Badge key={m} tone="bear">{m}</Badge>) : <span className="text-12 text-faint">None</span>}
        </div>
        <div className="flex items-center gap-1.5">
          <span className="label-caps mr-1 w-20 shrink-0">Execution</span>
          <RatingBars value={t.rating} />
          {t.rating ? <span className="num text-12 text-muted">{t.rating}/5</span> : null}
        </div>
        {t.notes ? <p className="whitespace-pre-wrap text-13 leading-[1.55]">{t.notes}</p> : null}
        {t.imgs?.length ? <ScreenshotGallery paths={t.imgs} /> : null}
      </div>
    </Drawer>
  );
}
