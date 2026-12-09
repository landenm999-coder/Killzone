'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type Logical,
  type MouseEventParams,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import type { DataQuality, EngineSnapshot, QualifiedBar, Root, SessionWindow, Setup, Timeframe, TradeSymbol } from '@kz/core';
import { ErrorState, IconButton, Menu, QualityBadge, Segmented, Skeleton, cn, fmtPrice } from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';
import * as live from '@/lib/live';
import { aggregate, bucketOf, lowerBound } from './aggregate';
import { buildModel, makeIndexer } from './model';
import { ModelOverlay, type OverlayToggles } from './overlay';
import { fromChartTime, toChartTime } from './time';
import { alpha, readTokens, type ChartTokens } from './tokens';

export const CHART_TFS: Timeframe[] = ['1m', '5m', '15m', '1h'];
const TOGGLE_LABEL: Record<keyof OverlayToggles, string> = {
  sessions: 'Session boxes',
  levels: 'Liquidity levels',
  fvgs: 'Fair value gaps',
  structure: 'Swings, BOS / MSS',
  setups: 'Setups and R:R',
};

export interface ModelChartProps {
  root: Root;
  /** Label shown in the legend (MNQ shares NQ's price). */
  symbol?: TradeSymbol;
  tf: Timeframe;
  onTfChange?: (tf: Timeframe) => void;
  onSymbolChange?: (s: TradeSymbol) => void;
  /** Live mode subscribes to @/lib/live; static mode draws `bars`. */
  bars?: QualifiedBar[];
  snapshot: EngineSnapshot | null;
  sessions: SessionWindow[];
  focusSetupId?: string | null;
  extraSetups?: Setup[];
  asOf?: number;
  /** Zoom to this time window (ms) when it changes. */
  focusRange?: { from: number; to: number } | null;
  className?: string;
  /** Hide the toolbar (compact embeds). */
  toolbar?: boolean;
}

interface Legend {
  bar: QualifiedBar | null;
  prev: number | null;
}

function chartOptions(tk: ChartTokens) {
  return {
    layout: {
      background: { type: ColorType.Solid, color: tk.bg },
      textColor: tk.muted,
      fontFamily: '"IBM Plex Mono", ui-monospace, monospace',
      fontSize: 11,
      attributionLogo: false,
    },
    grid: { vertLines: { visible: false }, horzLines: { color: alpha(tk.line, 0.6), style: LineStyle.Solid } },
    rightPriceScale: { borderColor: tk.line, scaleMargins: { top: 0.08, bottom: 0.16 } },
    timeScale: { borderColor: tk.line, timeVisible: true, secondsVisible: false, rightOffset: 14, barSpacing: 7, minBarSpacing: 0.6 },
    crosshair: {
      mode: CrosshairMode.Normal,
      vertLine: { color: alpha(tk.muted, 0.55), width: 1 as const, style: LineStyle.Dashed, labelBackgroundColor: tk.raised },
      horzLine: { color: alpha(tk.muted, 0.55), width: 1 as const, style: LineStyle.Dashed, labelBackgroundColor: tk.raised },
    },
  };
}

function candleOptions(tk: ChartTokens) {
  return {
    upColor: tk.bull,
    downColor: tk.bear,
    borderUpColor: tk.bull,
    borderDownColor: tk.bear,
    wickUpColor: tk.bull,
    wickDownColor: tk.bear,
    priceLineColor: alpha(tk.text, 0.5),
    priceLineStyle: LineStyle.Dotted,
    priceFormat: { type: 'price' as const, precision: 2, minMove: 0.25 },
  };
}

const toCandle = (b: QualifiedBar) => ({ time: toChartTime(b.t) as UTCTimestamp, open: b.o, high: b.h, low: b.l, close: b.c });

export function ModelChart({
  root,
  symbol,
  tf,
  onTfChange,
  onSymbolChange,
  bars: staticBars,
  snapshot,
  sessions,
  focusSetupId,
  extraSetups,
  asOf,
  focusRange,
  className,
  toolbar = true,
}: ModelChartProps) {
  const host = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const overlayRef = useRef<ModelOverlay | null>(null);
  const tokensRef = useRef<ChartTokens | null>(null);
  const aggRef = useRef<QualifiedBar[]>([]);
  const rawRef = useRef<QualifiedBar[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [quality, setQuality] = useState<DataQuality | null>(null);
  const [legend, setLegend] = useState<Legend>({ bar: null, prev: null });
  const [rev, setRev] = useState(0);
  const [toggles, setToggles] = useState<OverlayToggles>({ sessions: true, levels: true, fvgs: true, structure: true, setups: true });
  const hovering = useRef(false);
  const { resolved } = useTheme();
  const volColor = useCallback((b: QualifiedBar) => {
    const tk = tokensRef.current!;
    return alpha(b.c >= b.o ? tk.bull : tk.bear, tk.dark ? 0.24 : 0.22);
  }, []);

  /* create chart once */
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const tk = readTokens();
    tokensRef.current = tk;
    const chart = createChart(el, { ...chartOptions(tk), autoSize: true });
    const candles = chart.addSeries(CandlestickSeries, candleOptions(tk));
    const vol = chart.addSeries(HistogramSeries, { priceScaleId: 'vol', priceFormat: { type: 'volume' }, lastValueVisible: false, priceLineVisible: false });
    chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.86, bottom: 0 }, visible: false });
    const ov = new ModelOverlay(tk);
    candles.attachPrimitive(ov);
    chartRef.current = chart;
    candleRef.current = candles;
    volRef.current = vol;
    overlayRef.current = ov;

    const onMove = (p: MouseEventParams<Time>) => {
      const agg = aggRef.current;
      if (!p.time || p.point === undefined || p.point.x < 0) {
        hovering.current = false;
        const n = agg.length;
        setLegend({ bar: agg[n - 1] ?? null, prev: agg[n - 2]?.c ?? null });
        return;
      }
      hovering.current = true;
      const t = fromChartTime(p.time as number);
      const i = lowerBound(agg, t);
      const b = agg[i] && Math.abs(agg[i].t - t) < 90_000 ? agg[i] : agg[Math.max(0, i - 1)];
      setLegend({ bar: b ?? null, prev: agg[agg.indexOf(b) - 1]?.c ?? null });
    };
    chart.subscribeCrosshairMove(onMove);
    return () => {
      chart.unsubscribeCrosshairMove(onMove);
      chart.remove();
      chartRef.current = null;
      candleRef.current = null;
      volRef.current = null;
      overlayRef.current = null;
    };
  }, []);

  /* theme */
  useEffect(() => {
    const c = chartRef.current;
    if (!c) return;
    const tk = readTokens();
    tokensRef.current = tk;
    c.applyOptions(chartOptions(tk));
    candleRef.current?.applyOptions(candleOptions(tk));
    volRef.current?.setData(aggRef.current.map((b) => ({ time: toChartTime(b.t) as UTCTimestamp, value: b.v, color: volColor(b) })));
    setRev((r) => r + 1);
  }, [resolved, volColor]);

  /* full redraw from raw 1m bars */
  const setAll = useCallback(
    (raw: QualifiedBar[], fit: boolean) => {
      rawRef.current = raw;
      const agg = aggregate(raw, tf);
      aggRef.current = agg;
      candleRef.current?.setData(agg.map(toCandle));
      volRef.current?.setData(agg.map((b) => ({ time: toChartTime(b.t) as UTCTimestamp, value: b.v, color: volColor(b) })));
      if (fit && chartRef.current && agg.length) {
        const n = agg.length;
        const show = tf === '1m' ? 180 : tf === '5m' ? 150 : tf === '15m' ? 130 : 120;
        chartRef.current.timeScale().setVisibleLogicalRange({ from: (n - show) as Logical, to: (n + 12) as Logical });
      }
      if (!hovering.current) setLegend({ bar: agg[agg.length - 1] ?? null, prev: agg[agg.length - 2]?.c ?? null });
      setRev((r) => r + 1);
    },
    [tf, volColor],
  );

  /* incremental tail update */
  const updateTail = useCallback(
    (raw: QualifiedBar[]) => {
      const prevAgg = aggRef.current;
      rawRef.current = raw;
      const lastPrev = prevAgg[prevAgg.length - 1];
      const from = lastPrev ? lowerBound(raw, lastPrev.t) : 0;
      const tail = aggregate(raw, tf, from);
      const keep = lastPrev ? prevAgg.length - 1 : 0;
      const next = prevAgg.slice(0, keep).concat(tail);
      const newBar = next.length !== prevAgg.length;
      aggRef.current = next;
      for (const b of tail) {
        candleRef.current?.update(toCandle(b));
        volRef.current?.update({ time: toChartTime(b.t) as UTCTimestamp, value: b.v, color: volColor(b) });
      }
      if (!hovering.current) setLegend({ bar: next[next.length - 1] ?? null, prev: next[next.length - 2]?.c ?? null });
      if (newBar) setRev((r) => r + 1);
    },
    [tf, volColor],
  );

  /* data source */
  useEffect(() => {
    if (staticBars) {
      setAll(staticBars, !focusRange);
      setQuality(staticBars[staticBars.length - 1]?.quality ?? null);
      setStatus(staticBars.length ? 'ready' : 'loading');
      return;
    }
    setStatus('loading');
    let first = true;
    let lastT = 0;
    let lastLen = 0;
    let unsub: (() => void) | null = null;
    try {
      unsub = live.subscribeLiveBars(root, (u) => {
        setQuality(u.quality);
        const reset = first || u.last.t < lastT || u.bars.length < lastLen || u.bars.length - lastLen > 5;
        if (reset) setAll(u.bars, true);
        else updateTail(u.bars);
        if (first && u.bars.length) setStatus('ready');
        first = false;
        lastT = u.last.t;
        lastLen = u.bars.length;
      });
    } catch {
      setStatus('error');
    }
    const slow = setTimeout(() => {
      if (first) setStatus((s) => (s === 'loading' ? 'error' : s));
    }, 20_000);
    return () => {
      clearTimeout(slow);
      unsub?.();
    };
  }, [root, tf, staticBars, setAll, updateTail, focusRange]);

  /* overlays: rebuild on snapshot / new bar / focus / toggles (throttled by those deps) */
  const model = useMemo(
    () =>
      buildModel({ bars: aggRef.current, tf, root, snapshot, sessions, focusSetupId, extraSetups, asOf }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rev, tf, root, snapshot, sessions, focusSetupId, extraSetups, asOf],
  );
  useEffect(() => {
    overlayRef.current?.set(model, toggles, tokensRef.current ?? undefined);
  }, [model, toggles, rev]);

  /* zoom to a window or to the focused setup */
  const focus = useMemo(() => {
    if (focusRange) return focusRange;
    if (!focusSetupId) return null;
    const s = [...(snapshot?.setups ?? []), ...(extraSetups ?? [])].find((x) => x.id === focusSetupId);
    if (!s) return null;
    return { from: s.sweep.t - 40 * 60_000, to: (s.closedAt ?? s.updatedAt) + 30 * 60_000 };
  }, [focusRange, focusSetupId, snapshot, extraSetups]);
  const focusKey = focus ? `${focusSetupId}:${tf}:${focusRange?.from ?? ''}` : null;
  const lastFocusKey = useRef<string | null>(null);
  useEffect(() => {
    if (!focus || !focusKey || status !== 'ready' || lastFocusKey.current === focusKey) return;
    const agg = aggRef.current;
    if (!agg.length) return;
    lastFocusKey.current = focusKey;
    const idx = makeIndexer(agg, tf);
    const a = idx(bucketOf(focus.from, tf));
    const b = idx(bucketOf(focus.to, tf));
    const pad = Math.max(6, (b - a) * 0.15);
    chartRef.current?.timeScale().setVisibleLogicalRange({ from: (a - pad) as Logical, to: (b + pad) as Logical });
  }, [focus, focusKey, status, tf, rev]);

  const fit = () => {
    const n = aggRef.current.length;
    chartRef.current?.timeScale().setVisibleLogicalRange({ from: (n - 160) as Logical, to: (n + 12) as Logical });
    chartRef.current?.priceScale('right').applyOptions({ autoScale: true });
  };

  const lb = legend.bar;
  const chg = lb && legend.prev !== null ? lb.c - legend.prev : null;
  const up = lb ? lb.c >= lb.o : true;

  return (
    <div className={cn('relative flex min-h-0 flex-col', className)}>
      {toolbar ? (
        <div className="flex h-10 shrink-0 items-center gap-2 px-2 hairline-b sm:px-3">
          {onSymbolChange ? (
            <Segmented
              label="Instrument"
              mono
              size="sm"
              value={symbol ?? root}
              onChange={onSymbolChange}
              options={(['NQ', 'ES', 'MNQ', 'MES'] as TradeSymbol[]).map((s) => ({ value: s, label: s }))}
            />
          ) : null}
          {onTfChange ? (
            <Segmented label="Timeframe" mono size="sm" value={tf} onChange={onTfChange} options={CHART_TFS.map((t) => ({ value: t, label: t }))} />
          ) : null}
          <div className="ml-auto flex items-center gap-1">
            <Menu
              align="end"
              width={200}
              trigger={(p) => <IconButton {...p} icon="layers" label="Overlays" size="sm" />}
              items={[
                { kind: 'label', label: 'Overlays' },
                ...(Object.keys(TOGGLE_LABEL) as (keyof OverlayToggles)[]).map((k) => ({
                  label: TOGGLE_LABEL[k],
                  checked: toggles[k],
                  onSelect: () => setToggles((t) => ({ ...t, [k]: !t[k] })),
                })),
              ]}
            />
            <IconButton icon="crosshair" label="Reset view" size="sm" onClick={fit} />
          </div>
        </div>
      ) : null}
      <div className="relative min-h-0 flex-1">
        <div ref={host} className="absolute inset-0" />
        {/* crosshair legend */}
        <div className="pointer-events-none absolute left-1.5 top-1 z-[2] flex max-w-[calc(100%-80px)] flex-wrap rounded-[3px] bg-bg/85 px-1.5 py-0.5 items-center gap-x-3 gap-y-0.5 sm:left-3">
          <span className="num text-12 font-semibold">
            {symbol ?? root}
            <span className="ml-1.5 font-normal text-muted">{tf}</span>
          </span>
          {lb ? (
            <span className="num flex gap-2 text-11 text-muted">
              <span className="max-sm:hidden">
                O <span className={up ? 'text-bull' : 'text-bear'}>{fmtPrice(lb.o)}</span>
              </span>
              <span className="max-sm:hidden">
                H <span className={up ? 'text-bull' : 'text-bear'}>{fmtPrice(lb.h)}</span>
              </span>
              <span className="max-sm:hidden">
                L <span className={up ? 'text-bull' : 'text-bear'}>{fmtPrice(lb.l)}</span>
              </span>
              <span>
                C <span className={up ? 'text-bull' : 'text-bear'}>{fmtPrice(lb.c)}</span>
              </span>
              {chg !== null ? (
                <span className={cn('max-sm:hidden', chg > 0 ? 'text-bull' : chg < 0 ? 'text-bear' : '')}>
                  {chg > 0 ? '+' : chg < 0 ? '−' : ''}
                  {fmtPrice(Math.abs(chg))}
                </span>
              ) : null}
              <span className="max-sm:hidden">V {Math.round(lb.v).toLocaleString('en-US')}</span>
            </span>
          ) : null}
          {quality ? (
            <span className="pointer-events-auto">
              <QualityBadge quality={quality} />
            </span>
          ) : null}
        </div>
        {status === 'loading' ? (
          <div className="absolute inset-0 z-[3] flex flex-col justify-end gap-2 bg-bg p-6" aria-label="Loading chart">
            <div className="flex h-2/3 items-end gap-[5px]">
              {Array.from({ length: 48 }, (_, i) => (
                <Skeleton key={i} className="w-2" style={{ height: `${30 + ((i * 37) % 55)}%` }} />
              ))}
            </div>
          </div>
        ) : status === 'error' ? (
          <div className="absolute inset-0 z-[3] flex items-center justify-center bg-bg">
            <ErrorState title="No bars from the feed" error="The data feed hasn't sent bars yet. Check Account → Data sources." onRetry={() => location.reload()} />
          </div>
        ) : null}
      </div>
    </div>
  );
}
