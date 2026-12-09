'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BacktestResult, DataQuality, EngineConfig, EntryMode, QualifiedBar, Root, Setup, TradeSymbol } from '@kz/core';
import { DEFAULT_ENGINE_CONFIG } from '@kz/engine';
import { Badge, Button, EmptyState, ErrorState, Field, Input, QualityBadge, Segmented, Skeleton, Stat, StatStrip, Switch, Table, cn, fmtTime, type Column } from '@/components/ui';
import { getBars } from '@/lib/api';
import { now } from '@/lib/live';
import { EquityChart } from '@/features/analytics/charts/EquityChart';
import { PageHead } from '@/features/trades/components/PageHead';
import { fmtPf, fmtR, money, moneyHeadline, num, pct } from '@/features/trades/lib/format';
import { useJournalContext } from '@/features/trades/store';
import { GroupTable } from './components/GroupTable';
import { SetupDrawer } from './components/SetupDrawer';
import { cancelBacktest, runBacktest } from './run';

const DAY = 86_400_000;
type Lookback = '5' | '10' | '20' | '60';
type Size = 'full' | 'micro';

interface Cfg {
  lookback: Lookback;
  size: Size;
  contracts: string;
  fees: string;
  minRR: string;
  entryMode: EntryMode;
  killzoneOnly: boolean;
  requireSmt: boolean;
}

const SESSION_ORDER = ['asia', 'london', 'nyPre', 'nyAM', 'nyLunch', 'nyPM', 'none'];
const SESSION_LABEL: Record<string, string> = { asia: 'Asia', london: 'London', nyPre: 'NY pre-open', nyAM: 'NY AM', nyLunch: 'NY lunch', nyPM: 'NY PM', none: 'Outside sessions', null: 'Outside sessions' };
const STAGE_TONE: Record<string, 'bull' | 'bear' | 'muted' | 'accent' | 'neutral'> = { won: 'bull', lost: 'bear', invalidated: 'muted', expired: 'muted', triggered: 'accent', armed: 'neutral' };

function Region({ title, meta, children, className }: { title: string; meta?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <section className={cn('flex min-w-0 flex-col bg-bg', className)}>
      <header className="flex h-9 items-center gap-2 px-3 hairline-b">
        <h2 className="text-12 font-semibold">{title}</h2>
        {meta ? <span className="num text-11 text-faint">{meta}</span> : null}
      </header>
      {children}
    </section>
  );
}

export function BacktestPage() {
  const ctx = useJournalContext();
  const base: EngineConfig = (ctx.settings?.engine as EngineConfig | undefined) ?? (DEFAULT_ENGINE_CONFIG as EngineConfig);
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [bars, setBars] = useState<{ NQ: QualifiedBar[]; ES: QualifiedBar[]; key: string } | null>(null);
  const [state, setState] = useState<{ status: 'idle' | 'loading' | 'running' | 'done' | 'error'; error?: unknown; ms?: number; where?: string }>({ status: 'idle' });
  const [result, setResult] = useState<BacktestResult | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'trades' | 'all'>('trades');
  const runId = useRef(0);

  // Defaults from the user's engine settings once loaded.
  useEffect(() => {
    if (cfg || !ctx.ready) return;
    setCfg({ lookback: '10', size: 'full', contracts: '1', fees: '4.50', minRR: String(base.minRR ?? 2), entryMode: base.entryMode ?? 'edge', killzoneOnly: !!base.killzoneOnly, requireSmt: !!base.requireSmt });
  }, [ctx.ready, cfg, base]);

  const set = <K extends keyof Cfg>(k: K, v: Cfg[K]) => setCfg((c) => (c ? { ...c, [k]: v } : c));

  const run = useCallback(async () => {
    if (!cfg) return;
    const id = ++runId.current;
    try {
      // Touch the feed first: in demo mode the replay clock only exists once the fixture market has loaded.
      await getBars('NQ', '1m', now() - 60_000, now());
      const to = now();
      const key = `${cfg.lookback}|${Math.floor(to / DAY)}`;
      let b = bars;
      if (!b || b.key !== key) {
        setState({ status: 'loading' });
        const from = to - (+cfg.lookback + 4) * DAY; // + weekend / prior-week lookback for PWH/PWL
        const [NQ, ES] = await Promise.all([getBars('NQ', '1m', from, to), getBars('ES', '1m', from, to)]);
        b = { NQ, ES, key };
        if (id !== runId.current) return;
        setBars(b);
      }
      if (!b.NQ.length) {
        setResult(null);
        setState({ status: 'done' });
        return;
      }
      setState({ status: 'running' });
      const config: EngineConfig = { ...base, minRR: num(cfg.minRR) || base.minRR, entryMode: cfg.entryMode, killzoneOnly: cfg.killzoneOnly, requireSmt: cfg.requireSmt };
      const symbols: Record<Root, TradeSymbol> = cfg.size === 'micro' ? { NQ: 'MNQ', ES: 'MES' } : { NQ: 'NQ', ES: 'ES' };
      const r = await runBacktest({ bars: { NQ: b.NQ, ES: b.ES }, config, fees: num(cfg.fees) || 0, contracts: Math.max(1, Math.round(num(cfg.contracts) || 1)), symbols });
      if (id !== runId.current) return;
      setResult(r.result);
      setState({ status: 'done', ms: r.ms, where: r.where });
    } catch (error) {
      if (id === runId.current) setState({ status: 'error', error });
    }
  }, [cfg, bars, base]);

  // First run once config is ready.
  const ran = useRef(false);
  useEffect(() => {
    if (cfg && !ran.current) {
      ran.current = true;
      void run();
    }
  }, [cfg, run]);

  const quality: DataQuality | null = bars?.NQ.length ? bars.NQ[bars.NQ.length - 1].quality : null;
  const range = bars?.NQ.length ? `${new Date(bars.NQ[0].t).toISOString().slice(0, 10)} → ${new Date(bars.NQ[bars.NQ.length - 1].t).toISOString().slice(0, 10)}` : '';

  const tradeBySetup = useMemo(() => new Map((result?.trades ?? []).map((t) => [t.setupId, t])), [result]);
  const eq = useMemo(() => {
    let cum = 0, pk = 0;
    return (result?.trades ?? []).map((t, i) => {
      cum += t.r;
      pk = Math.max(pk, cum);
      return {
        v: cum,
        dd: cum - pk,
        date: t.tradingDate,
        readout: (
          <>
            <span className="text-faint">#{i + 1}</span>
            <span>{t.tradingDate}</span>
            <span className="text-text">
              {t.root} {t.direction}
            </span>
            <span>{t.levelKind.replace('_', ' ')}</span>
            <span className={t.r > 0 ? 'text-bull' : 'text-bear'}>{fmtR(t.r)}</span>
            <span>
              cum <span className="text-text">{fmtR(cum, 1)}</span>
            </span>
          </>
        ),
      };
    });
  }, [result]);

  const setups = useMemo(() => {
    const xs = [...(result?.setups ?? [])].sort((a, b) => b.sweep.t - a.sweep.t);
    return filter === 'trades' ? xs.filter((s) => tradeBySetup.has(s.id)) : xs;
  }, [result, filter, tradeBySetup]);

  const cols: Column<Setup>[] = [
    { key: 't', header: 'Swept', sortValue: (s) => s.sweep.t, cell: (s) => <span className="num text-12">{(s.tradingDate ?? '').slice(5)} <span className="text-faint">{fmtTime(s.sweep.t)}</span></span>, width: 112 },
    { key: 'root', header: 'Root', sortValue: (s) => s.root, cell: (s) => <span className="num font-medium">{s.root}</span>, width: 56 },
    { key: 'dir', header: 'Side', sortValue: (s) => s.direction, cell: (s) => <span className={cn('num text-11 font-medium', s.direction === 'long' ? 'text-bull' : 'text-bear')}>{s.direction.toUpperCase()}</span>, width: 64 },
    { key: 'level', header: 'Level', sortValue: (s) => s.sweep.level.kind, cell: (s) => <span className="num text-12">{s.sweep.level.kind.replace('_', ' ')}</span>, hideBelow: 'sm' },
    { key: 'session', header: 'Session', sortValue: (s) => s.session ?? '', cell: (s) => <span className="text-12 text-muted">{SESSION_LABEL[String(s.session)] ?? s.session}</span>, hideBelow: 'md' },
    { key: 'score', header: 'Score', numeric: true, sortValue: (s) => s.score, cell: (s) => s.score, width: 64 },
    { key: 'rr', header: 'R:R', numeric: true, sortValue: (s) => s.rr ?? null, cell: (s) => (s.rr != null ? s.rr.toFixed(1) : '—'), width: 56, hideBelow: 'sm' },
    { key: 'stage', header: 'Outcome', sortValue: (s) => s.stage, cell: (s) => <Badge tone={STAGE_TONE[s.stage] ?? 'muted'}>{s.stage}</Badge>, width: 96 },
    { key: 'r', header: 'R', numeric: true, sortValue: (s) => tradeBySetup.get(s.id)?.r ?? null, cell: (s) => { const t = tradeBySetup.get(s.id); return t ? <span className={t.r > 0 ? 'text-bull' : 'text-bear'}>{fmtR(t.r)}</span> : <span className="text-faint">—</span>; }, width: 72 },
  ];

  const st = result?.stats;
  const busy = state.status === 'loading' || state.status === 'running';

  return (
    <div className="flex flex-1 flex-col">
      <PageHead
        title="Backtest"
        meta={
          <>
            {quality ? <QualityBadge quality={quality} /> : null}
            {range ? <span className="num max-sm:hidden">{range}</span> : null}
            {state.ms != null && state.status === 'done' ? <span className="num text-faint max-md:hidden">{Math.round(state.ms)} ms · {state.where}</span> : null}
          </>
        }
      />

      {/* Config */}
      {cfg ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void run();
          }}
          className="grid grid-cols-2 items-end gap-x-3 gap-y-2.5 px-4 py-3 hairline-b max-sm:px-3 sm:flex sm:flex-wrap"
        >
          <Field label="History">
            {() => <Segmented<Lookback> label="History" mono value={cfg.lookback} onChange={(v) => set('lookback', v)} options={[{ value: '5', label: '5D' }, { value: '10', label: '10D' }, { value: '20', label: '20D' }, { value: '60', label: '60D' }]} />}
          </Field>
          <Field label="Contract">
            {() => <Segmented<Size> label="Contract" mono value={cfg.size} onChange={(v) => set('size', v)} options={[{ value: 'full', label: 'NQ/ES' }, { value: 'micro', label: 'MNQ/MES' }]} />}
          </Field>
          <Field label="Qty">{(id) => <Input id={id} numeric inputMode="numeric" value={cfg.contracts} onChange={(e) => set('contracts', e.target.value)} className="sm:w-16" />}</Field>
          <Field label="Fees / RT">{(id) => <Input id={id} numeric inputMode="decimal" suffix="$" value={cfg.fees} onChange={(e) => set('fees', e.target.value)} className="sm:w-24" />}</Field>
          <Field label="Min R:R">{(id) => <Input id={id} numeric inputMode="decimal" value={cfg.minRR} onChange={(e) => set('minRR', e.target.value)} className="sm:w-20" />}</Field>
          <Field label="Entry">
            {() => <Segmented<EntryMode> label="Entry" value={cfg.entryMode} onChange={(v) => set('entryMode', v)} options={[{ value: 'edge', label: 'Zone edge' }, { value: 'ce', label: 'CE' }]} />}
          </Field>
          <div className="col-span-2 flex h-7 items-center gap-4">
            <Switch checked={cfg.killzoneOnly} onChange={(v) => set('killzoneOnly', v)} label="Killzone only" />
            <Switch checked={cfg.requireSmt} onChange={(v) => set('requireSmt', v)} label="Require SMT" />
          </div>
          <div className="col-span-2 flex items-center gap-2 sm:ml-auto">
            {busy ? (
              <Button
                variant="ghost"
                onClick={() => {
                  runId.current++;
                  cancelBacktest();
                  setState({ status: 'idle' });
                }}
              >
                Cancel
              </Button>
            ) : null}
            <Button type="submit" variant="primary" icon="refresh" loading={busy} className="max-sm:flex-1">
              {state.status === 'loading' ? 'Loading bars' : state.status === 'running' ? 'Running' : 'Run backtest'}
            </Button>
          </div>
        </form>
      ) : (
        <div className="px-4 py-3 hairline-b">
          <Skeleton className="h-12 w-full" />
        </div>
      )}

      {state.status === 'error' ? (
        <ErrorState title="Backtest failed" error={state.error} onRetry={() => void run()} />
      ) : !result && busy ? (
        <div className="flex flex-col gap-3 p-4">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-56 w-full" />
        </div>
      ) : state.status === 'done' && !result ? (
        <EmptyState icon="backtest" title="No stored bars to test on" body="The scanner stores NQ and ES 1m bars as it runs (Yahoo keeps about 7–30 days of 1m history). In demo mode the fixture days are used." />
      ) : result && st ? (
        <div className={cn('flex flex-col transition-opacity duration-[var(--dur)]', busy && 'opacity-60')}>
          <StatStrip className="hairline-b">
            <Stat label="Trades" value={String(st.trades)} sub={`${st.setups} setups detected`} />
            <Stat label="Win rate" value={st.trades ? pct(st.winRate) : '—'} sub={`${st.wins}W ${st.losses}L`} />
            <Stat label="Total R" value={fmtR(st.totalR, 1)} tone={st.totalR > 0 ? 'bull' : st.totalR < 0 ? 'bear' : undefined} sub={`${fmtR(st.expectancyR)} per trade`} />
            <Stat label="Net P&L" value={moneyHeadline(st.netPnl)} tone={st.netPnl > 0 ? 'bull' : st.netPnl < 0 ? 'bear' : undefined} sub={`${money(st.expectancyUsd)} per trade`} />
            <Stat label="Profit factor" value={st.profitFactor == null ? (st.wins ? '∞' : '—') : fmtPf(st.profitFactor)} sub={`avg win ${fmtR(st.avgWinR)} · loss ${fmtR(st.avgLossR)}`} />
            <Stat label="Max drawdown" value={st.maxDrawdownR ? `−${st.maxDrawdownR.toFixed(1)}R` : '0R'} tone={st.maxDrawdownR ? 'bear' : undefined} sub={money(-st.maxDrawdownUsd)} />
          </StatStrip>

          {result.trades.length ? (
            <Region title="Equity in R" meta={`${result.trades.length} trades · 1R per trade`} className="hairline-b">
              <EquityChart points={eq} fmt={(v) => `${v < 0 ? '−' : v > 0 ? '+' : ''}${Math.abs(v).toFixed(v % 1 ? 1 : 0)}R`} height={240} label="Cumulative R by backtest trade" idle={<span>{fmtR(st.totalR, 1)} total · max DD {st.maxDrawdownR.toFixed(1)}R · hover for each trade</span>} />
            </Region>
          ) : (
            <p className="px-4 py-4 text-12 text-muted hairline-b">No setups triggered and resolved with these settings. Lower the minimum R:R or turn off the killzone / SMT filters.</p>
          )}

          <div className="grid grid-cols-1 gap-px bg-line hairline-b md:grid-cols-2 xl:grid-cols-3">
            <Region title="By session" meta="ET">
              <GroupTable groups={st.bySession} order={SESSION_ORDER} label={(k) => SESSION_LABEL[k] ?? k} />
            </Region>
            <Region title="By level swept">
              <GroupTable groups={st.byLevelKind} label={(k) => k.replace('_', ' ')} />
            </Region>
            <Region title="By score">
              <GroupTable groups={st.byScoreBucket} order={Object.keys(st.byScoreBucket).sort().reverse()} />
            </Region>
            <Region title="By direction">
              <GroupTable groups={st.byDirection} order={['long', 'short']} label={(k) => (k === 'long' ? 'Long' : 'Short')} />
            </Region>
            <Region title="By weekday">
              <GroupTable groups={st.byWeekday} order={['Mon', 'Tue', 'Wed', 'Thu', 'Fri']} />
            </Region>
            <Region title="By root">
              <GroupTable groups={st.byRoot} order={['NQ', 'ES']} />
            </Region>
          </div>

          <Region
            title="Setups"
            meta={`${setups.length}${filter === 'trades' ? ' traded' : ''}`}
          >
            <div className="flex items-center gap-2 px-3 py-2 hairline-b">
              <Segmented size="sm" label="Show" value={filter} onChange={setFilter} options={[{ value: 'trades', label: `Traded ${result.trades.length}` }, { value: 'all', label: `All ${result.setups.length}` }]} />
              <span className="text-11 text-faint max-sm:hidden">Click a row for the checklist and timeline</span>
            </div>
            <Table
              columns={cols}
              rows={setups}
              rowKey={(s) => s.id}
              onRowClick={(s) => setOpenId(s.id)}
              selectedKey={openId}
              empty={<EmptyState compact title="No setups" body="Nothing was detected with these settings." />}
            />
          </Region>
        </div>
      ) : null}

      <SetupDrawer setup={openId ? result?.setups.find((s) => s.id === openId) ?? null : null} trade={openId ? tradeBySetup.get(openId) : undefined} order={setups.map((s) => s.id)} onNavigate={setOpenId} onClose={() => setOpenId(null)} />
    </div>
  );
}
