'use client';
import { useMemo, useState, type MouseEvent, type ReactNode } from 'react';
import { cn } from '@/components/ui';
import { niceTicks, px, useSize } from './useSize';

export interface BarDatum {
  key: string;
  /** Short axis label. */
  label: string;
  v: number;
  readout: ReactNode;
}

const AXIS_W = 64;
const PAD_T = 8;
const PAD_B = 20;

/** Signed bar chart (daily P&L, per-setup R…). Bull/bear bars, zero line, crosshair readout. */
export function DailyBars({ data, fmt, height = 140, idle, label, onSelect, className }: { data: BarDatum[]; fmt: (v: number) => string; height?: number; idle?: ReactNode; label: string; onSelect?: (key: string) => void; className?: string }) {
  const [ref, { w }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const H = height;
  const plotW = Math.max(10, w - AXIS_W - 4);
  const plotH = H - PAD_T - PAD_B;

  const geo = useMemo(() => {
    const vals = [0, ...data.map((d) => d.v)];
    const ticks = niceTicks(Math.min(...vals), Math.max(...vals), 3);
    const lo = Math.min(ticks[0], ...vals), hi = Math.max(ticks[ticks.length - 1], ...vals);
    const y = (v: number) => PAD_T + plotH * (1 - (v - lo) / (hi - lo || 1));
    const n = data.length;
    const step = n ? plotW / n : plotW;
    const bw = Math.max(1, Math.min(24, step * 0.72));
    const every = Math.max(1, Math.ceil(n / Math.max(2, Math.floor(plotW / 64))));
    return { y, ticks, step, bw, n, every };
  }, [data, plotW, plotH]);

  const idx = (e: MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.max(0, Math.min(geo.n - 1, Math.floor((e.clientX - r.left) / geo.step)));
  };
  const hd = hover != null ? data[hover] : null;
  const y0 = geo.y(0);

  return (
    <div className={cn('flex flex-col', className)}>
      <div className="num flex h-6 items-center gap-3 truncate px-3 text-12 text-muted">{hd ? hd.readout : idle}</div>
      <div ref={ref} style={{ height: H }}>
        {w > 0 && data.length ? (
          <svg
            width={w}
            height={H}
            role="img"
            aria-label={label}
            className={cn('block touch-pan-y select-none', onSelect && 'cursor-pointer')}
            onPointerMove={(e) => setHover(idx(e))}
            onPointerDown={(e) => setHover(idx(e))}
            onPointerLeave={() => setHover(null)}
            onClick={(e) => onSelect?.(data[idx(e)].key)}
          >
            {geo.ticks.map((t) => (
              <g key={t}>
                <line x1={0} x2={plotW} y1={px(geo.y(t))} y2={px(geo.y(t))} stroke="var(--line)" strokeDasharray={t === 0 ? undefined : '2 3'} />
                <text x={w - 2} y={geo.y(t) + 3.5} textAnchor="end" className="num" fontSize={11} fill="var(--faint)">
                  {fmt(t)}
                </text>
              </g>
            ))}
            {hover != null ? <rect x={geo.step * hover} y={PAD_T} width={geo.step} height={plotH} fill="var(--hover)" /> : null}
            {data.map((d, i) => {
              const x = geo.step * i + (geo.step - geo.bw) / 2;
              const y1 = geo.y(d.v);
              return <rect key={d.key} x={x} y={Math.min(y0, y1)} width={geo.bw} height={Math.max(1, Math.abs(y1 - y0))} fill={d.v >= 0 ? 'var(--bull)' : 'var(--bear)'} opacity={hover == null || hover === i ? 0.9 : 0.55} />;
            })}
            <line x1={0} x2={plotW} y1={px(y0)} y2={px(y0)} stroke="var(--line-strong)" />
            {data.map((d, i) =>
              i % geo.every === 0 ? (
                <text key={d.key} x={i === 0 ? 2 : geo.step * i + geo.step / 2} y={H - 5} textAnchor={i === 0 ? 'start' : 'middle'} className="num" fontSize={11} fill="var(--faint)">
                  {d.label}
                </text>
              ) : null,
            )}
          </svg>
        ) : null}
      </div>
    </div>
  );
}
