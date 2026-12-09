'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Trade } from '@kz/core';
import { Badge, Button, Dialog, Icon, Segmented, Textarea, cn, toast } from '@/components/ui';
import { calc } from '../lib/calc';
import { parseImport, planImport, type ImportPlan, type ParsedImport } from '../lib/csv';
import { fmtPrice, money, tone } from '../lib/format';
import { symbolRoot } from '../lib/instruments';
import { now } from '@/lib/live';
import { getTrades, importTradesDeduped } from '../store';

type Row = { t: Trade; status: 'add' | 'existing' | 'lookalike' | 'dupInFile' };

const STATUS: Record<Row['status'], { label: string; tone: 'bull' | 'muted' | 'warn' }> = {
  add: { label: 'New', tone: 'bull' },
  existing: { label: 'Already in journal', tone: 'muted' },
  lookalike: { label: 'Same as a stored trade', tone: 'warn' },
  dupInFile: { label: 'Repeated in file', tone: 'muted' },
};

/** CSV import with a preview of exactly what will be added and what will be skipped, and why. */
export function ImportDialog({ open, onClose, accountId }: { open: boolean; onClose: () => void; accountId?: string }) {
  const [text, setText] = useState('');
  const [fileName, setFileName] = useState('');
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState<'add' | 'skip'>('add');
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setText('');
      setFileName('');
      setShow('add');
    }
  }, [open]);

  const parsed = useMemo<ParsedImport | { err: string } | null>(() => (text.trim() ? parseImport(text, now()) : null), [text]);
  const plan = useMemo<ImportPlan | null>(() => {
    if (!parsed || 'err' in parsed) return null;
    const ts = accountId ? parsed.trades.map((t) => (t.accountId ? t : { ...t, accountId })) : parsed.trades;
    return planImport(ts, getTrades());
  }, [parsed, accountId]);

  const rows: Row[] = useMemo(() => {
    if (!plan) return [];
    const add = plan.add.map((t) => ({ t, status: 'add' as const }));
    const skip = [...plan.existing.map((t) => ({ t, status: 'existing' as const })), ...plan.lookalike.map((t) => ({ t, status: 'lookalike' as const })), ...plan.dupInFile.map((t) => ({ t, status: 'dupInFile' as const }))];
    return show === 'add' ? add : skip;
  }, [plan, show]);

  const skipped = plan ? plan.existing.length + plan.lookalike.length + plan.dupInFile.length : 0;
  const addNet = plan ? plan.add.reduce((s, t) => s + calc(t).pnl, 0) : 0;

  async function readFile(f: File | undefined) {
    if (!f) return;
    setFileName(f.name);
    setText(await f.text());
  }

  async function go() {
    if (!plan?.add.length) return;
    setBusy(true);
    try {
      const r = await importTradesDeduped(plan.add);
      toast({ title: `Imported ${r.added} trade${r.added === 1 ? '' : 's'}`, body: 'Open each one to tag its setup and mistakes.', tone: 'bull' });
      onClose();
    } catch (e) {
      toast({ title: 'Import failed', body: e instanceof Error ? e.message : undefined, tone: 'bear' });
    } finally {
      setBusy(false);
    }
  }

  const fmt = parsed && !('err' in parsed) ? parsed : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title="Import trades"
      description="TradingView Paper Trading history, or a CSV exported from this journal (or the old one)."
      footer={
        <>
          <span className="num mr-auto text-12 text-muted">
            {plan ? (
              <>
                {plan.add.length} to add{skipped ? ` · ${skipped} skipped` : ''}
                {fmt?.open ? ` · ${fmt.open} open position${fmt.open > 1 ? 's' : ''} skipped` : ''}
                {fmt?.bad ? ` · ${fmt.bad} unreadable row${fmt.bad > 1 ? 's' : ''}` : ''}
              </>
            ) : null}
          </span>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={!plan?.add.length} loading={busy} onClick={go}>
            {plan?.add.length ? `Import ${plan.add.length} trade${plan.add.length > 1 ? 's' : ''}` : 'Import'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            void readFile(e.dataTransfer.files[0]);
          }}
          className={cn('flex flex-wrap items-center gap-3 rounded-ctl border border-dashed px-3 py-3', drag ? 'border-accent bg-accent-soft' : 'border-line')}
        >
          <Button icon="upload" onClick={() => fileRef.current?.click()}>
            Choose CSV
          </Button>
          <span className="num min-w-0 flex-1 truncate text-12 text-muted">{fileName || 'or drop a .csv file here, or paste the text below'}</span>
          <input ref={fileRef} type="file" accept=".csv,text/csv" hidden onChange={(e) => void readFile(e.target.files?.[0])} />
        </div>

        {!fmt ? (
          <Textarea
            aria-label="CSV text"
            rows={5}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              setFileName('');
            }}
            placeholder="Symbol,Side,Type,Qty,Price,Fill Price,Status,Commission,Closing Time,Order ID"
            className="num text-12"
          />
        ) : null}

        {parsed && 'err' in parsed ? (
          <p role="alert" className="flex items-start gap-1.5 text-12 text-bear">
            <Icon name="alert" size={14} className="mt-px shrink-0" />
            {parsed.err}
          </p>
        ) : null}

        {fmt && plan ? (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{fmt.format === 'tradingview' ? 'TradingView Paper Trading' : 'Journal CSV'}</Badge>
              {fmt.format === 'tradingview' ? <span className="num text-12 text-muted">{fmt.fills} fills → {fmt.trades.length} round trips (FIFO)</span> : <span className="num text-12 text-muted">{fmt.trades.length} rows</span>}
              <Button
                size="sm"
                variant="ghost"
                className="ml-auto"
                onClick={() => {
                  setText('');
                  setFileName('');
                }}
              >
                Clear
              </Button>
            </div>
            <div className="flex items-center gap-3">
              <Segmented
                size="sm"
                label="Show"
                value={show}
                onChange={setShow}
                options={[
                  { value: 'add', label: `To add ${plan.add.length}` },
                  { value: 'skip', label: `Skipped ${skipped}` },
                ]}
              />
              {show === 'add' && plan.add.length ? (
                <span className={cn('num text-12', tone(addNet) === 'pos' ? 'text-bull' : tone(addNet) === 'neg' ? 'text-bear' : 'text-muted')}>{money(addNet)} net</span>
              ) : null}
            </div>
            <div className="max-h-72 overflow-auto rounded-ctl border border-line">
              {rows.length ? (
                <table className="w-full border-collapse text-12">
                  <thead className="sticky top-0 bg-panel">
                    <tr className="h-7 hairline-b text-11 uppercase tracking-[0.05em] text-muted">
                      <th className="px-2 text-left font-medium">Date</th>
                      <th className="px-2 text-left font-medium">Symbol</th>
                      <th className="px-2 text-left font-medium">Side</th>
                      <th className="px-2 text-right font-medium">Qty</th>
                      <th className="px-2 text-right font-medium max-sm:hidden">Entry</th>
                      <th className="px-2 text-right font-medium max-sm:hidden">Exit</th>
                      <th className="px-2 text-right font-medium">P&amp;L</th>
                      {show === 'skip' ? <th className="px-2 text-left font-medium max-sm:hidden">Reason</th> : null}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 300).map(({ t, status }) => {
                      const pnl = calc(t).pnl;
                      return (
                        <tr key={t.id + status} className="h-7 hairline-b">
                          <td className="num whitespace-nowrap px-2">
                            {t.date} <span className="text-faint">{t.time}</span>
                          </td>
                          <td className="num px-2">{symbolRoot(t.symbol)}</td>
                          <td className={cn('num px-2 text-11', t.side === 'Long' ? 'text-bull' : 'text-bear')}>{t.side.toUpperCase()}</td>
                          <td className="num px-2 text-right">{t.qty}</td>
                          <td className="num px-2 text-right text-muted max-sm:hidden">{fmtPrice(t.entry, t.symbol)}</td>
                          <td className="num px-2 text-right text-muted max-sm:hidden">{fmtPrice(t.exit, t.symbol)}</td>
                          <td className={cn('num px-2 text-right', pnl > 0 && 'text-bull', pnl < 0 && 'text-bear')}>{money(pnl)}</td>
                          {show === 'skip' ? (
                            <td className="px-2 max-sm:hidden">
                              <Badge tone={STATUS[status].tone}>{STATUS[status].label}</Badge>
                            </td>
                          ) : null}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ) : (
                <p className="px-3 py-6 text-center text-12 text-muted">{show === 'add' ? 'Nothing new in this file. Every trade is already in your journal.' : 'Nothing skipped.'}</p>
              )}
              {rows.length > 300 ? <p className="num px-2 py-1.5 text-11 text-faint">Showing 300 of {rows.length}</p> : null}
            </div>
          </>
        ) : null}

        {!text ? (
          <details className="text-12 text-muted">
            <summary className="cursor-pointer select-none text-text">Exporting from TradingView</summary>
            <ol className="mt-2 list-decimal space-y-1 pl-5">
              <li>Open the Paper Trading panel under any chart.</li>
              <li>On the History tab, use the ⋯ menu to show Side, Qty, Fill Price, Status, Commission and Closing Time.</li>
              <li>TradingView logo in the panel → Export data → History → Export.</li>
              <li>Drop the file here. Fills pair into round trips, first in first out; partial fills and reversals are split correctly. Re-imports never duplicate.</li>
            </ol>
            <p className="mt-2">Point values are set for ES, MES, NQ, MNQ, YM, MYM, RTY, M2K, CL, MCL, GC and MGC, including dated (MNQZ2026) and continuous (NQ1!) symbols. Open positions are skipped until closed.</p>
          </details>
        ) : null}
      </div>
    </Dialog>
  );
}
