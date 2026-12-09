'use client';
import { useEffect, useMemo, type KeyboardEvent, type ReactNode } from 'react';
import { Badge, Button, Icon, IconButton, cn } from '@/components/ui';
import type { CalcTrade } from '../lib/calc';
import type { Sort, SortKey } from '../lib/filters';
import { dur, fmtPrice, fmtR, fmtSignedPts, money, pct, signedPoints, tone } from '../lib/format';
import { symbolRoot } from '../lib/instruments';
import { stats } from '../lib/stats';
import { shortDate } from '../lib/time';
import { RatingBars } from './RatingInput';

export const PAGE_SIZE = 100;

interface Col {
  key: SortKey | 'mistakes' | 'model';
  label: string;
  numeric?: boolean;
  sortable?: boolean;
  hide?: 'md' | 'lg' | 'xl';
  width?: number;
}

const COLS: Col[] = [
  { key: 'date', label: 'Date', sortable: true, width: 128 },
  { key: 'symbol', label: 'Symbol', sortable: true, width: 92 },
  { key: 'side', label: 'Side', sortable: true, width: 64 },
  { key: 'qty', label: 'Qty', numeric: true, sortable: true, width: 52, hide: 'md' },
  { key: 'entry', label: 'Entry', numeric: true, sortable: true, hide: 'md' },
  { key: 'exit', label: 'Exit', numeric: true, sortable: true, hide: 'md' },
  { key: 'pts', label: 'Pts', numeric: true, sortable: true, hide: 'lg' },
  { key: 'pnl', label: 'P&L', numeric: true, sortable: true },
  { key: 'r', label: 'R', numeric: true, sortable: true },
  { key: 'hold', label: 'Hold', numeric: true, sortable: true, hide: 'lg' },
  { key: 'setupTag', label: 'Setup', sortable: true, hide: 'md' },
  { key: 'model', label: 'Model', hide: 'xl', width: 64 },
  { key: 'mistakes', label: 'Mistakes', hide: 'lg' },
  { key: 'rating', label: 'Exec', sortable: true, hide: 'xl', width: 60 },
];

const hideCls = { md: 'max-md:hidden', lg: 'max-lg:hidden', xl: 'max-xl:hidden' } as const;

export interface TradesGridProps {
  rows: CalcTrade[];
  sort: Sort;
  onSort: (k: SortKey) => void;
  page: number;
  onPage: (p: number) => void;
  selectedId?: string | null;
  onOpen: (t: CalcTrade) => void;
  /** trade id → in model? */
  inModel?: (t: CalcTrade) => boolean | null;
  loading?: boolean;
  empty?: ReactNode;
}

export function TradesGrid({ rows, sort, onSort, page, onPage, selectedId, onOpen, inModel, loading, empty }: TradesGridProps) {
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const p = Math.min(page, pages - 1);
  const slice = useMemo(() => rows.slice(p * PAGE_SIZE, (p + 1) * PAGE_SIZE), [rows, p]);
  const totals = useMemo(() => stats([...rows].sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? '')))), [rows]);

  useEffect(() => {
    if (page !== p) onPage(p);
  }, [page, p, onPage]);

  // Arrow keys move between rows (desktop table and mobile list).
  const onRowKey = (e: KeyboardEvent<HTMLElement>, t: CalcTrade) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen(t);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'j' && e.key !== 'k') return;
    e.preventDefault();
    const sib = (e.key === 'ArrowDown' || e.key === 'j' ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling) as HTMLElement | null;
    sib?.focus();
  };

  if (loading) {
    return (
      <div className="flex flex-col" aria-busy>
        {Array.from({ length: 8 }, (_, i) => (
          <div key={i} className="flex h-8 items-center gap-6 px-3 hairline-b">
            <div className="skeleton h-2.5 w-24 rounded-[3px]" />
            <div className="skeleton h-2.5 w-14 rounded-[3px]" />
            <div className="skeleton ml-auto h-2.5 w-16 rounded-[3px]" />
            <div className="skeleton h-2.5 w-10 rounded-[3px]" />
          </div>
        ))}
      </div>
    );
  }
  if (!rows.length) return <>{empty}</>;

  return (
    <div className="flex min-h-0 flex-col">
      {/* Desktop / tablet table */}
      <div className="min-w-0 overflow-x-auto max-sm:hidden">
        <table className="w-full border-collapse text-13">
          <caption className="sr-only">Trades</caption>
          <thead className="sticky top-0 z-[1]">
            <tr className="h-8 bg-bg hairline-b">
              {COLS.map((c) => {
                const active = sort.k === c.key;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    style={{ width: c.width }}
                    aria-sort={active ? (sort.d === 1 ? 'ascending' : 'descending') : undefined}
                    className={cn('whitespace-nowrap px-3 text-11 font-medium uppercase tracking-[0.05em] text-muted', c.numeric ? 'text-right' : 'text-left', c.hide && hideCls[c.hide])}
                  >
                    {c.sortable ? (
                      <button type="button" onClick={() => onSort(c.key as SortKey)} className={cn('group inline-flex items-center gap-1 uppercase hover:text-text', c.numeric && 'flex-row-reverse', active && 'text-text')}>
                        {c.label}
                        <Icon name={active ? (sort.d === 1 ? 'arrow-up' : 'arrow-down') : 'sort'} size={11} className={active ? 'opacity-90' : 'opacity-0 group-hover:opacity-40'} />
                      </button>
                    ) : (
                      c.label
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {slice.map((t) => {
              const pts = signedPoints(t.entry, t.exit, t.side);
              const m = inModel?.(t);
              return (
                <tr
                  key={t.id}
                  tabIndex={0}
                  aria-selected={selectedId === t.id}
                  onClick={() => onOpen(t)}
                  onKeyDown={(e) => onRowKey(e, t)}
                  className={cn('h-8 cursor-pointer hairline-b transition-colors duration-[var(--dur)] hover:bg-hover focus-visible:bg-hover focus-visible:outline-none', selectedId === t.id && 'bg-accent-soft hover:bg-accent-soft')}
                >
                  <td className="num whitespace-nowrap px-3 text-12">
                    <span className="text-text">{t.date}</span> <span className="text-faint">{t.time ?? ''}</span>
                  </td>
                  <td className="whitespace-nowrap px-3">
                    <span className="num font-medium">{symbolRoot(t.symbol)}</span>
                    {t.symbol !== symbolRoot(t.symbol) ? <span className="num ml-1 text-11 text-faint">{t.symbol.slice(symbolRoot(t.symbol).length)}</span> : null}
                    {t.imgs?.length ? <Icon name="eye" size={12} className="ml-1.5 inline text-faint" aria-label="Has screenshot" /> : null}
                  </td>
                  <td className="px-3">
                    <span className={cn('num text-11 font-medium', t.side === 'Long' ? 'text-bull' : 'text-bear')}>{t.side === 'Long' ? 'LONG' : 'SHORT'}</span>
                  </td>
                  <td className="num px-3 text-right max-md:hidden">{t.qty}</td>
                  <td className="num px-3 text-right text-muted max-md:hidden">{fmtPrice(t.entry, t.symbol)}</td>
                  <td className="num px-3 text-right text-muted max-md:hidden">{fmtPrice(t.exit, t.symbol)}</td>
                  <td className="num px-3 text-right text-muted max-lg:hidden">{fmtSignedPts(pts, t.symbol)}</td>
                  <td className={cn('num px-3 text-right font-medium', tone(t.pnl) === 'pos' && 'text-bull', tone(t.pnl) === 'neg' && 'text-bear')}>{money(t.pnl)}</td>
                  <td className="num px-3 text-right">{t.r == null ? <span className="text-faint">—</span> : fmtR(t.r)}</td>
                  <td className="num px-3 text-right text-muted max-lg:hidden">{t.hold == null ? '' : dur(t.hold)}</td>
                  <td className="max-w-44 truncate px-3 max-md:hidden">{t.setupTag ?? <span className="text-faint">—</span>}</td>
                  <td className="px-3 max-xl:hidden">{m == null ? <span className="text-faint">—</span> : m ? <Badge tone="accent">In</Badge> : <span className="text-12 text-muted">Out</span>}</td>
                  <td className="max-w-40 truncate px-3 text-12 max-lg:hidden">{t.mistakes?.length ? <span className="text-bear">{t.mistakes.join(', ')}</span> : null}</td>
                  <td className="px-3 max-xl:hidden">
                    <RatingBars value={t.rating} />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="h-8 bg-panel hairline-t">
              <td className="num whitespace-nowrap px-3 text-12 text-muted" colSpan={3}>
                {rows.length} trade{rows.length === 1 ? '' : 's'} · {totals.w}W {totals.l}L · {pct(totals.wr)}
              </td>
              <td className="max-md:hidden" colSpan={3} />
              <td className="max-lg:hidden" />
              <td className={cn('num px-3 text-right font-medium', tone(totals.net) === 'pos' && 'text-bull', tone(totals.net) === 'neg' && 'text-bear')}>{money(totals.net)}</td>
              <td className="num px-3 text-right text-12 text-muted" title="Total R over trades with a stop">
                {totals.rCount ? fmtR(totals.totalR, 1) : '—'}
              </td>
              <td className="num px-3 text-right text-12 text-muted max-lg:hidden">{totals.hold != null ? dur(totals.hold) : ''}</td>
              <td className="num px-3 text-12 text-muted max-md:hidden" colSpan={1}>
                fees {money(totals.fees, false)}
              </td>
              <td className="max-xl:hidden" />
              <td className="max-lg:hidden" />
              <td className="max-xl:hidden" />
            </tr>
          </tfoot>
        </table>
      </div>

      {/* Phone list */}
      <ul className="sm:hidden" aria-label="Trades">
        {slice.map((t) => (
          <li
            key={t.id}
            tabIndex={0}
            role="button"
            onClick={() => onOpen(t)}
            onKeyDown={(e) => onRowKey(e, t)}
            className="flex cursor-pointer items-center gap-3 px-3 py-2 hairline-b active:bg-press focus-visible:bg-hover focus-visible:outline-none"
          >
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2">
                <span className="num font-medium">{symbolRoot(t.symbol)}</span>
                <span className={cn('num text-11 font-medium', t.side === 'Long' ? 'text-bull' : 'text-bear')}>{t.side === 'Long' ? 'LONG' : 'SHORT'}</span>
                <span className="num text-11 text-faint">×{t.qty}</span>
                {t.mistakes?.length ? <span className="h-1.5 w-1.5 rounded-full bg-bear" aria-label={`${t.mistakes.length} mistakes`} /> : null}
              </p>
              <p className="num truncate text-11 text-muted">
                {shortDate(t.date)} {t.time ?? ''}
                {t.setupTag ? <span className="font-sans"> · {t.setupTag}</span> : null}
              </p>
            </div>
            <div className="text-right">
              <p className={cn('num font-medium', tone(t.pnl) === 'pos' && 'text-bull', tone(t.pnl) === 'neg' && 'text-bear')}>{money(t.pnl)}</p>
              <p className="num text-11 text-muted">{t.r == null ? '' : fmtR(t.r)}</p>
            </div>
          </li>
        ))}
        <li className="flex items-center justify-between bg-panel px-3 py-2 text-12">
          <span className="num text-muted">
            {rows.length} trades · {pct(totals.wr)}
          </span>
          <span className={cn('num font-medium', tone(totals.net) === 'pos' && 'text-bull', tone(totals.net) === 'neg' && 'text-bear')}>{money(totals.net)}</span>
        </li>
      </ul>

      {pages > 1 ? (
        <nav aria-label="Pages" className="flex items-center justify-end gap-1 px-3 py-2 hairline-t">
          <span className="num mr-2 text-12 text-muted">
            {p * PAGE_SIZE + 1}–{Math.min(rows.length, (p + 1) * PAGE_SIZE)} of {rows.length}
          </span>
          <IconButton icon="chevron-left" label="Previous page" disabled={p === 0} onClick={() => onPage(p - 1)} />
          {pageList(p, pages).map((x, i) =>
            x < 0 ? (
              <span key={`g${i}`} className="px-1 text-faint">
                …
              </span>
            ) : (
              <Button key={x} size="sm" variant={x === p ? 'secondary' : 'ghost'} aria-current={x === p ? 'page' : undefined} onClick={() => onPage(x)} className="num min-w-6">
                {x + 1}
              </Button>
            ),
          )}
          <IconButton icon="chevron-right" label="Next page" disabled={p >= pages - 1} onClick={() => onPage(p + 1)} />
        </nav>
      ) : null}
    </div>
  );
}

function pageList(p: number, n: number): number[] {
  if (n <= 7) return Array.from({ length: n }, (_, i) => i);
  const out = new Set([0, n - 1, p - 1, p, p + 1].filter((x) => x >= 0 && x < n));
  const xs = [...out].sort((a, b) => a - b);
  const res: number[] = [];
  xs.forEach((x, i) => {
    if (i && x - xs[i - 1] > 1) res.push(-1);
    res.push(x);
  });
  return res;
}
