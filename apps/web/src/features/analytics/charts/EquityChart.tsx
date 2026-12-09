'use client';
import { useId, useMemo, useState, type PointerEvent, type ReactNode } from 'react';
import { cn } from '@/components/ui';
import { niceTicks, px, useSize } from './useSize';

export interface EquityPoint {
  /** Cumulative value after this step. */
  v: number;
  /** Drawdown from running peak (≤ 0). */
  dd: number;
  /** Axis label (date). */
  date: string;
  /** Readout content for this step. */
  readout: ReactNode;
}

export interface EquityChartProps {
  points: EquityPoint[];
  /** Axis / readout number formatter (money or R). */
  fmt: (v: number) => string;
  height?: number;
  /** Height of the underwater (drawdown) strip; 0 hides it. */
  ddHeight?: number;
  /** Shown in the readout when not hovering. */
  idle?: ReactNode;
  className?: string;
  label: string;
}

const AXIS_W = 64;
const PAD_T = 10;
const PAD_B = 20;
const GAP = 10;

/**
 * Trade-by-trade equity curve with an underwater (drawdown) strip. Hand-rolled SVG at device size:
 * neutral line, area tinted bull above zero / bear below, crosshair + readout row on hover/touch.
 */
export function EquityChart({ points, fmt, height = 240, ddHeight = 52, idle, className, label }: EquityChartProps) {
  const [ref, { w }] = useSize<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const uid = useId().replace(/:/g, '');
  const H = height;
  const mainH = H - PAD_T - PAD_B - (ddHeight ? ddHeight + GAP : 0);
  const plotW = Math.max(10, w - AXIS_W - 4);

  const geo = useMemo(() => {
    const vals = [0, ...points.map((p) => p.v)];
    let mn = Math.min(...vals), mx = Math.max(...vals);
    if (mn === mx) { mn -= 1; mx += 1; }
    const padY = (mx - mn) * 0.06;
    const ticks = niceTicks(mn - padY, mx + padY, 4);
    const lo = Math.min(mn - padY, ticks[0]), hi = Math.max(mx + padY, ticks[ticks.length - 1]);
    const n = points.length;
    const x = (i: number) => 2 + (n ? (plotW * i) / n : 0);
    const y = (v: number) => PAD_T + mainH * (1 - (v - lo) / (hi - lo || 1));
    const ddMin = Math.min(-1e-9, ...points.map((p) => p.dd));
    const ddTop = PAD_T + mainH + GAP;
    const yd = (v: number) => ddTop + ddHeight * (v / ddMin);
    const line = `M${x(0)},${y(0)}` + points.map((p, i) => `L${x(i + 1)},${y(p.v)}`).join('');
    const area = `${line}L${x(n)},${y(0)}L${x(0)},${y(0)}Z`;
    const dd = `M${x(0)},${ddTop}` + points.map((p, i) => `L${x(i + 1)},${yd(p.dd)}`).join('') + `L${x(n)},${ddTop}Z`;
    const ddLine = `M${x(0)},${ddTop}` + points.map((p, i) => `L${x(i + 1)},${yd(p.dd)}`).join('');
    // ~5 date labels, de-duplicated.
    const k = Math.max(1, Math.round(n / Math.max(2, Math.floor(plotW / 110))));
    const xl: { i: number; d: string }[] = [];
    for (let i = 0; i < n; i += k) if (!xl.length || xl[xl.length - 1].d !== points[i].date) xl.push({ i: i + 1, d: points[i].date });
    return { x, y, yd, ticks, line, area, dd, ddLine, ddTop, ddMin, xl, n };
  }, [points, plotW, mainH, ddHeight]);

  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    if (!geo.n) return;
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - 2) / plotW) * geo.n);
    setHover(Math.max(1, Math.min(geo.n, i)));
  };

  const hp = hover != null ? points[hover - 1] : null;
  const y0 = geo.y(0);

  return (
    <div className={cn('flex flex-col', className)}>
      <div className="num flex h-6 items-center gap-3 truncate px-3 text-12 text-muted" aria-live="off">
        {hp ? hp.readout : idle}
      </div>
      <div ref={ref} className="relative" style={{ height: H }}>
        {w > 0 && points.length ? (
          <svg width={w} height={H} role="img" aria-label={label} className="block touch-pan-y select-none" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
            <defs>
              <clipPath id={`up${uid}`}>
                <rect x={0} y={0} width={w} height={Math.max(0, y0)} />
              </clipPath>
              <clipPath id={`dn${uid}`}>
                <rect x={0} y={y0} width={w} height={Math.max(0, PAD_T + mainH - y0)} />
              </clipPath>
            </defs>
            {/* grid + y labels */}
            {geo.ticks.map((t) => (
              <g key={t}>
                <line x1={0} x2={plotW + 2} y1={px(geo.y(t))} y2={px(geo.y(t))} stroke="var(--line)" strokeWidth={1} strokeDasharray={t === 0 ? undefined : '2 3'} />
                <text x={w - 2} y={geo.y(t) + 3.5} textAnchor="end" className="num" fontSize={11} fill="var(--faint)">
                  {fmt(t)}
                </text>
              </g>
            ))}
            <line x1={0} x2={plotW + 2} y1={px(y0)} y2={px(y0)} stroke="var(--line-strong)" strokeWidth={1} />
            {/* area split at zero */}
            <path d={geo.area} fill="var(--bull-soft)" clipPath={`url(#up${uid})`} />
            <path d={geo.area} fill="var(--bear-soft)" clipPath={`url(#dn${uid})`} />
            <path d={geo.line} fill="none" stroke="var(--text)" strokeWidth={1.5} strokeLinejoin="round" strokeLinecap="round" />
            {/* underwater strip */}
            {ddHeight ? (
              <g>
                <line x1={0} x2={plotW + 2} y1={px(geo.ddTop)} y2={px(geo.ddTop)} stroke="var(--line)" />
                <path d={geo.dd} fill="var(--bear-soft)" />
                {geo.ddMin < -1e-6 ? <path d={geo.ddLine} fill="none" stroke="var(--bear)" strokeWidth={1} strokeLinejoin="round" opacity={0.8} /> : null}
                <text x={w - 2} y={geo.ddTop + 11} textAnchor="end" fontSize={11} fill="var(--faint)">
                  DD
                </text>
                <text x={w - 2} y={geo.ddTop + ddHeight} textAnchor="end" className="num" fontSize={11} fill="var(--faint)">
                  {geo.ddMin < -1e-6 ? fmt(geo.ddMin) : ''}
                </text>
              </g>
            ) : null}
            {/* x labels */}
            {geo.xl.map(({ i, d }, k) => (
              <text key={i} x={Math.min(plotW - 30, Math.max(2, geo.x(i)))} y={H - 5} fontSize={11} className="num" fill="var(--faint)" textAnchor={k === 0 ? 'start' : 'middle'}>
                {d.slice(5)}
              </text>
            ))}
            {/* last point */}
            <circle cx={geo.x(geo.n)} cy={geo.y(points[geo.n - 1].v)} r={2.5} fill="var(--text)" />
            {/* crosshair */}
            {hp && hover != null ? (
              <g pointerEvents="none">
                <line x1={px(geo.x(hover))} x2={px(geo.x(hover))} y1={PAD_T} y2={ddHeight ? geo.ddTop + ddHeight : PAD_T + mainH} stroke="var(--muted)" strokeDasharray="2 2" />
                <circle cx={geo.x(hover)} cy={geo.y(hp.v)} r={3.5} fill="var(--bg)" stroke="var(--text)" strokeWidth={1.5} />
                <rect x={plotW + 4} y={geo.y(hp.v) - 8} width={AXIS_W - 6} height={16} rx={2} fill="var(--raised)" stroke="var(--line-strong)" />
                <text x={w - 4} y={geo.y(hp.v) + 3.5} textAnchor="end" className="num" fontSize={11} fill="var(--text)">
                  {fmt(hp.v)}
                </text>
              </g>
            ) : null}
          </svg>
        ) : null}
      </div>
    </div>
  );
}
