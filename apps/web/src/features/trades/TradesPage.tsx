'use client';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Trade } from '@kz/core';
import { Badge, Button, EmptyState, ErrorState, IconButton, Menu, toast } from '@/components/ui';
import { useHotkeys } from '@/hooks/useHotkeys';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { adherence } from './lib/adherence';
import type { CalcTrade } from './lib/calc';
import { MISTAKES, isSample } from './lib/constants';
import { exportCSV } from './lib/csv';
import { matchesFilter, nextSort, sortTrades, type Sort, type TradeFilter } from './lib/filters';
import { setupTags } from './lib/group';
import { symbolRoot } from './lib/instruments';
import { clearSampleData, loadSampleData, useJournalContext, useTrades } from './store';
import { useSetups } from './useSetups';
import { FilterBar } from './components/FilterBar';
import { ImportDialog } from './components/ImportDialog';
import { PageHead } from './components/PageHead';
import { TradeDrawer } from './components/TradeDrawer';
import { TradeFormDialog } from './components/TradeFormDialog';
import { TradesGrid } from './components/TradesGrid';

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function TradesPage() {
  const { all, status, error, reload } = useTrades();
  const ctx = useJournalContext();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const [filter, setFilter] = useLocalStorage<TradeFilter>('kz-trades-filter', {});
  const [sort, setSort] = useLocalStorage<Sort>('kz-trades-sort', { k: 'date', d: -1 });
  const [page, setPage] = useState(0);
  const [openId, setOpenId] = useState<string | null>(null);
  const [form, setForm] = useState<{ open: boolean; initial?: Partial<Trade> }>({ open: false });
  const [importOpen, setImportOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Deep links: ?new=1 opens the form, ?id=<trade> opens the drawer, ?import=1 opens import.
  useEffect(() => {
    const isNew = params.get('new');
    const id = params.get('id');
    const imp = params.get('import');
    const setup = params.get('setup');
    const mistake = params.get('mistake');
    if (!isNew && !id && !imp && !setup && !mistake) return;
    if (setup || mistake) setFilter({ ...(setup ? { setup } : {}), ...(mistake ? { mistake } : {}) });
    if (isNew) {
      const date = params.get('date') ?? undefined;
      setForm({ open: true, initial: date ? { date } : undefined });
    }
    if (id) setOpenId(id);
    if (imp) setImportOpen(true);
    router.replace(pathname, { scroll: false });
  }, [params, router, pathname]); // eslint-disable-line react-hooks/exhaustive-deps

  const rows = useMemo(() => sortTrades(all.filter((t) => matchesFilter(t, filter)), sort), [all, filter, sort]);
  useEffect(() => setPage(0), [filter, sort]);

  const range = useMemo(() => (all.length ? { from: all[0].date, to: all[all.length - 1].date } : { from: undefined, to: undefined }), [all]);
  const { setups } = useSetups(range.from, range.to, ctx.tz);
  const adh = useMemo(() => adherence(all, setups, ctx.tz), [all, setups, ctx.tz]);
  const inModel = useCallback((t: CalcTrade) => {
    const m = adh.matches.get(t.id);
    if (!m) return null;
    if (m.setupId) return true;
    return adh.unchecked.some((u) => u.id === t.id) ? null : false;
  }, [adh]);

  const tags = useMemo(() => setupTags(all), [all]);
  const mistakes = useMemo(() => [...new Set([...MISTAKES, ...all.flatMap((t) => t.mistakes ?? [])])], [all]);
  const symbols = useMemo(() => [...new Set(all.map((t) => symbolRoot(t.symbol)))].sort(), [all]);
  const hasSample = useMemo(() => all.some(isSample), [all]);

  const open = openId ? all.find((t) => t.id === openId) ?? null : null;
  const match = open ? adh.matches.get(open.id) : undefined;

  // N (log trade) is global in the shell; I opens import here.
  useHotkeys({ i: () => setImportOpen(true) });
  const [returnTo, setReturnTo] = useState<string | null>(null);

  async function sample() {
    setBusy(true);
    try {
      const n = await loadSampleData({ tz: ctx.tz, today: ctx.today, accountId: ctx.account?.id });
      toast({ title: `Loaded ${n} sample trades`, body: 'Remove them any time from the trades menu.' });
    } finally {
      setBusy(false);
    }
  }
  async function clearSample() {
    const n = await clearSampleData();
    toast({ title: `Removed ${n} sample trades` });
  }

  const empty = all.length === 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHead
        title="Trades"
        meta={!empty ? <span className="num">{all.length} total</span> : null}
        actions={
          <>
            <Button icon="upload" onClick={() => setImportOpen(true)} className="max-sm:hidden" shortcut="I">
              Import
            </Button>
            <Menu
              align="end"
              width={220}
              trigger={(p) => <IconButton {...p} icon="more" label="More actions" />}
              items={[
                { label: 'Import CSV', icon: 'upload', onSelect: () => setImportOpen(true) },
                { kind: 'separator' },
                { label: `Export ${rows.length === all.length ? 'all' : rows.length} as CSV`, icon: 'download', disabled: !rows.length, onSelect: () => download(`killzone-trades-${ctx.today}.csv`, exportCSV(rows)) },
                { label: 'Export (old journal columns)', icon: 'download', disabled: !rows.length, onSelect: () => download(`trades-legacy-${ctx.today}.csv`, exportCSV(rows, { legacyOnly: true })) },
                {
                  label: 'Copy as CSV',
                  icon: 'link',
                  disabled: !rows.length,
                  onSelect: async () => {
                    try {
                      await navigator.clipboard.writeText(exportCSV(rows));
                      toast({ title: `Copied ${rows.length} trades as CSV` });
                    } catch {
                      toast({ title: 'Clipboard blocked by the browser', body: 'Use Export instead.', tone: 'warn' });
                    }
                  },
                },
                { kind: 'separator' },
                hasSample ? { label: 'Remove sample trades', icon: 'trash', danger: true, onSelect: () => void clearSample() } : { label: 'Load sample trades', icon: 'layers', onSelect: () => void sample() },
              ]}
            />
            <Button variant="primary" icon="plus" shortcut="N" onClick={() => setForm({ open: true })}>
              Log trade
            </Button>
          </>
        }
      />

      {!empty ? (
        <FilterBar f={filter} onChange={setFilter} setups={tags} mistakes={mistakes} symbols={symbols} accounts={ctx.accounts} searchId="kz-search" />
      ) : null}

      {hasSample ? (
        <div className="flex items-center gap-2 bg-panel px-4 py-1.5 text-12 text-muted hairline-b max-sm:px-3">
          <Badge>Sample</Badge> Includes sample trades.
          <button type="button" onClick={() => void clearSample()} className="text-accent hover:underline">
            Remove them
          </button>
        </div>
      ) : null}

      <div className="min-h-0 flex-1">
        {status === 'error' ? (
          <ErrorState title="Couldn’t load your trades" error={error} onRetry={() => void reload()} />
        ) : (
          <TradesGrid
            rows={rows}
            sort={sort}
            onSort={(k) => setSort(nextSort(sort, k))}
            page={page}
            onPage={setPage}
            selectedId={openId}
            onOpen={(t) => setOpenId(t.id)}
            inModel={inModel}
            loading={status !== 'ready' && empty}
            empty={
              empty ? (
                <EmptyState
                  icon="trades"
                  title="Your trades will appear here"
                  body="Log a trade by hand (N), import your TradingView Paper Trading history or an export from the old journal, or load about 40 sample NQ/ES trades to explore."
                  action={
                    <div className="flex flex-wrap justify-center gap-2">
                      <Button variant="primary" icon="plus" onClick={() => setForm({ open: true })}>
                        Log trade
                      </Button>
                      <Button icon="upload" onClick={() => setImportOpen(true)}>
                        Import CSV
                      </Button>
                      <Button variant="ghost" loading={busy} onClick={() => void sample()}>
                        Load sample trades
                      </Button>
                    </div>
                  }
                />
              ) : (
                <EmptyState
                  icon="filter"
                  title="No trades match these filters"
                  body="Change the search or filters to see more."
                  action={
                    <Button size="sm" onClick={() => setFilter({})}>
                      Clear filters
                    </Button>
                  }
                />
              )
            }
          />
        )}
      </div>

      <TradeDrawer
        trade={open}
        order={rows.map((t) => t.id)}
        onNavigate={setOpenId}
        onClose={() => setOpenId(null)}
        onEdit={(t) => {
          setReturnTo(t.id);
          setOpenId(null);
          setForm({ open: true, initial: t });
        }}
        accounts={ctx.accounts}
        matchedSetupId={match?.setupId ?? null}
        matchedVia={match?.via ?? null}
      />
      <TradeFormDialog
        open={form.open}
        initial={form.initial}
        onOpenChange={(o) => {
          setForm((f) => ({ ...f, open: o }));
          if (!o && returnTo) {
            setOpenId(returnTo);
            setReturnTo(null);
          }
        }}
      />
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} accountId={ctx.account?.id} />
    </div>
  );
}
