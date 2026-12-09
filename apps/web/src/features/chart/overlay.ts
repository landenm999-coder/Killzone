'use client';
/**
 * TJR model overlay as a lightweight-charts v5 series primitive.
 * Everything is precomputed into logical-index space (see buildModel) so a
 * frame only converts logical→x and price→y for the visible items.
 *
 * Layers: background (session boxes, FVGs, R:R box fills) and top (levels,
 * structure breaks, swing points, setup lines, right-edge labels).
 */
import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  Logical,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';
import { alpha, type ChartTokens } from './tokens';

type Target = Parameters<IPrimitivePaneRenderer['draw']>[0];

export interface OvSession {
  label: string;
  killzone: boolean;
  i0: number;
  i1: number;
  hi: number;
  lo: number;
}
export interface OvLevel {
  id: string;
  label: string;
  price: number;
  i0: number;
  /** null = extends to the right edge (unswept). */
  i1: number | null;
  swept: boolean;
  ref: boolean;
  highlight?: boolean;
}
export interface OvFvg {
  i0: number;
  i1: number | null;
  top: number;
  bottom: number;
  ce: number;
  bull: boolean;
  touched: boolean;
  inverted: boolean;
  highlight?: boolean;
}
export interface OvSwing {
  i: number;
  price: number;
  high: boolean;
}
export interface OvBreak {
  i0: number;
  i1: number;
  level: number;
  bull: boolean;
  mss: boolean;
  highlight?: boolean;
}
export interface OvSetup {
  id: string;
  focused: boolean;
  long: boolean;
  entry: number;
  stop: number;
  targets: { price: number; label: string }[];
  i0: number;
  i1: number | null;
  rr?: number;
  stage: string;
  zone?: { top: number; bottom: number };
  sweep?: { i: number; price: number; label: string };
}

export interface OverlayModel {
  sessions: OvSession[];
  levels: OvLevel[];
  fvgs: OvFvg[];
  swings: OvSwing[];
  breaks: OvBreak[];
  setups: OvSetup[];
  /** Last bar logical index. */
  lastIndex: number;
  decimals: number;
}

export const EMPTY_MODEL: OverlayModel = { sessions: [], levels: [], fvgs: [], swings: [], breaks: [], setups: [], lastIndex: 0, decimals: 2 };

export interface OverlayToggles {
  sessions: boolean;
  levels: boolean;
  fvgs: boolean;
  structure: boolean;
  setups: boolean;
}

const FONT = '500 10.5px "IBM Plex Mono", ui-monospace, monospace';
const FONT_SANS = '500 10.5px "IBM Plex Sans", ui-sans-serif, sans-serif';

function fmt(v: number, d: number) {
  return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

class Ctx {
  constructor(
    public chart: IChartApi,
    public series: ISeriesApi<SeriesType>,
  ) {}
  x(i: number): number | null {
    return this.chart.timeScale().logicalToCoordinate(i as Logical);
  }
  y(p: number): number | null {
    return this.series.priceToCoordinate(p);
  }
}

function pill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, fg: string, bg: string, border?: string, strike = false) {
  ctx.font = FONT;
  const w = ctx.measureText(text).width + 8;
  const h = 15;
  const top = Math.round(y - h / 2) + 0.5;
  const left = Math.round(x) + 0.5;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(left, top, w, h, 2);
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + 4, top + h / 2 + 0.5);
  if (strike) {
    ctx.strokeStyle = fg;
    ctx.beginPath();
    ctx.moveTo(left + 3, top + h / 2 + 0.5);
    ctx.lineTo(left + w - 3, top + h / 2 + 0.5);
    ctx.stroke();
  }
  return w;
}

function hline(ctx: CanvasRenderingContext2D, x0: number, x1: number, y: number, color: string, dash: number[] = [], width = 1) {
  const yy = Math.round(y) + (width % 2 ? 0.5 : 0);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.beginPath();
  ctx.moveTo(x0, yy);
  ctx.lineTo(x1, yy);
  ctx.stroke();
  ctx.setLineDash([]);
}

class BackgroundRenderer implements IPrimitivePaneRenderer {
  constructor(private o: ModelOverlay) {}
  draw() {}
  drawBackground(target: Target) {
    const o = this.o;
    const c = o.ctx;
    if (!c) return;
    const { model: m, tokens: tk, toggles } = o;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const W = mediaSize.width;
      const H = mediaSize.height;
      const half = o.barHalfWidth();
      const rightX = (i1: number | null) => (i1 === null ? W : (c.x(i1) ?? W));

      // Session boxes: text colour at low alpha, never a hue.
      if (toggles.sessions) {
        for (const s of m.sessions) {
          const x0 = c.x(s.i0);
          const x1 = c.x(s.i1);
          if (x0 === null || x1 === null || x1 < 0 || x0 > W) continue;
          const yh = c.y(s.hi);
          const yl = c.y(s.lo);
          const l = x0 - half;
          const r = x1 + half;
          if (s.killzone) {
            ctx.fillStyle = alpha(tk.text, tk.dark ? 0.035 : 0.03);
            ctx.fillRect(l, 0, r - l, H);
          }
          if (yh !== null && yl !== null) {
            ctx.fillStyle = alpha(tk.text, tk.dark ? 0.045 : 0.04);
            ctx.fillRect(l, yh, r - l, yl - yh);
            ctx.strokeStyle = alpha(tk.text, tk.dark ? 0.16 : 0.18);
            ctx.lineWidth = 1;
            ctx.strokeRect(Math.round(l) + 0.5, Math.round(yh) + 0.5, Math.round(r - l), Math.round(yl - yh));
            ctx.font = FONT_SANS;
            ctx.fillStyle = alpha(tk.text, 0.55);
            const inside = yh < 34;
            ctx.textBaseline = inside ? 'top' : 'bottom';
            if (r - l > 30) ctx.fillText(s.label, Math.max(l + 4, 4), inside ? yh + 4 : yh - 3);
          }
        }
      }

      // FVGs: direction tint, extend until mitigated (inverted) or right edge.
      if (toggles.fvgs) {
        for (const f of m.fvgs) {
          const x0 = c.x(f.i0);
          if (x0 === null || x0 > W) continue;
          const x1 = f.i1 === null ? W : rightX(f.i1);
          if (x1 < 0) continue;
          const yt = c.y(f.top);
          const yb = c.y(f.bottom);
          if (yt === null || yb === null) continue;
          const col = f.bull ? tk.bull : tk.bear;
          const a = f.inverted ? 0.05 : f.highlight ? 0.22 : f.touched ? 0.08 : 0.13;
          ctx.fillStyle = alpha(col, a);
          ctx.fillRect(x0 - half, yt, x1 - x0 + half, yb - yt);
          if (f.highlight) {
            ctx.strokeStyle = alpha(col, 0.6);
            ctx.lineWidth = 1;
            ctx.strokeRect(Math.round(x0 - half) + 0.5, Math.round(yt) + 0.5, Math.round(x1 - x0 + half), Math.round(yb - yt));
          }
          const yc = c.y(f.ce);
          if (yc !== null && !f.inverted) hline(ctx, x0 - half, x1, yc, alpha(col, 0.45), [2, 3]);
        }
      }

      // R:R box fills.
      if (toggles.setups) {
        for (const s of m.setups) {
          if (!s.focused) continue;
          const x0 = c.x(s.i0);
          const x1 = s.i1 === null ? c.x(m.lastIndex + 12) : c.x(s.i1);
          if (x0 === null || x1 === null) continue;
          const ye = c.y(s.entry);
          const ys = c.y(s.stop);
          const t1 = s.targets[0];
          const yt = t1 ? c.y(t1.price) : null;
          if (ye === null || ys === null) continue;
          ctx.fillStyle = alpha(tk.bear, 0.14);
          ctx.fillRect(x0, Math.min(ye, ys), x1 - x0, Math.abs(ys - ye));
          if (yt !== null) {
            ctx.fillStyle = alpha(tk.bull, 0.13);
            ctx.fillRect(x0, Math.min(ye, yt), x1 - x0, Math.abs(yt - ye));
          }
          if (s.zone) {
            const zt = c.y(s.zone.top);
            const zb = c.y(s.zone.bottom);
            if (zt !== null && zb !== null) {
              ctx.strokeStyle = alpha(tk.text, 0.35);
              ctx.setLineDash([3, 3]);
              ctx.strokeRect(Math.round(x0) + 0.5, Math.round(zt) + 0.5, Math.round(x1 - x0), Math.round(zb - zt));
              ctx.setLineDash([]);
            }
          }
        }
      }
    });
  }
}

interface Label {
  y: number;
  text: string;
  fg: string;
  bg: string;
  border?: string;
  strike?: boolean;
  prio: number;
}

class TopRenderer implements IPrimitivePaneRenderer {
  constructor(private o: ModelOverlay) {}
  draw(target: Target) {
    const o = this.o;
    const c = o.ctx;
    if (!c) return;
    const { model: m, tokens: tk, toggles } = o;
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      const W = mediaSize.width;
      const H = mediaSize.height;
      const d = m.decimals;
      const labels: Label[] = [];

      if (toggles.levels) {
        for (const l of m.levels) {
          const y = c.y(l.price);
          if (y === null || y < -20 || y > H + 20) continue;
          const x0 = Math.max(0, c.x(l.i0) ?? 0);
          const x1 = l.i1 === null ? W : (c.x(l.i1) ?? W);
          if (x1 < 0 || x0 > W) continue;
          if (l.ref) {
            hline(ctx, x0, W, y, alpha(tk.muted, 0.5), [1, 3]);
            labels.push({ y, text: l.label, fg: tk.muted, bg: tk.bg, prio: 0 });
          } else if (l.swept) {
            // Swept: dashed up to the sweep, small struck label where it was taken.
            hline(ctx, x0, x1, y, alpha(tk.muted, l.highlight ? 0.9 : 0.5), [4, 3]);
            if (x1 > 0 && x1 < W - 40) {
              ctx.font = FONT;
              const tw = ctx.measureText(l.label).width;
              const lx = x1 + 4;
              ctx.fillStyle = alpha(tk.muted, l.highlight ? 1 : 0.8);
              ctx.textBaseline = 'middle';
              ctx.fillText(l.label, lx, y);
              ctx.strokeStyle = ctx.fillStyle;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(lx - 1, Math.round(y) + 0.5);
              ctx.lineTo(lx + tw + 1, Math.round(y) + 0.5);
              ctx.stroke();
            }
          } else {
            hline(ctx, x0, W, y, alpha(tk.text, l.highlight ? 0.85 : 0.42), [], 1);
            labels.push({
              y,
              text: `${l.label} ${fmt(l.price, d)}`,
              fg: tk.text,
              bg: tk.bg,
              border: alpha(tk.text, l.highlight ? 0.7 : 0.28),
              prio: 2,
            });
          }
        }
      }

      if (toggles.structure) {
        for (const b of m.breaks) {
          const x0 = c.x(b.i0);
          const x1 = c.x(b.i1);
          const y = c.y(b.level);
          if (x0 === null || x1 === null || y === null || x1 < 0 || x0 > W) continue;
          const col = b.bull ? tk.bull : tk.bear;
          hline(ctx, x0, x1, y, alpha(col, b.highlight ? 0.95 : 0.7), [1, 2], 1);
          ctx.font = '600 9.5px "IBM Plex Mono", ui-monospace, monospace';
          ctx.fillStyle = alpha(col, b.highlight ? 1 : 0.85);
          ctx.textBaseline = b.bull ? 'bottom' : 'top';
          const txt = b.mss ? 'MSS' : 'BOS';
          const tw = ctx.measureText(txt).width;
          ctx.fillText(txt, (x0 + x1) / 2 - tw / 2, b.bull ? y - 2 : y + 2);
        }
        for (const s of m.swings) {
          const x = c.x(s.i);
          const y = c.y(s.price);
          if (x === null || y === null || x < -4 || x > W + 4) continue;
          ctx.fillStyle = alpha(tk.text, 0.45);
          ctx.beginPath();
          ctx.arc(x, s.high ? y - 5 : y + 5, 1.6, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      if (toggles.setups) {
        for (const s of m.setups) {
          const x0 = c.x(s.i0);
          const xr = s.i1 === null ? c.x(m.lastIndex + 12) : c.x(s.i1);
          if (x0 === null || xr === null) continue;
          const ye = c.y(s.entry);
          const ys = c.y(s.stop);
          if (ye === null || ys === null) continue;
          if (!s.focused) {
            // Other active setups: a short entry tick + label, nothing more.
            hline(ctx, x0, xr, ye, alpha(tk.text, 0.5), [6, 4]);
            continue;
          }
          const risk = Math.abs(s.entry - s.stop);
          hline(ctx, x0, xr, ye, tk.text, [], 1);
          hline(ctx, x0, xr, ys, tk.bear, [], 1);
          ctx.font = FONT;
          ctx.textBaseline = 'middle';
          const tag = (y: number, text: string, color: string, above: boolean) => {
            ctx.font = FONT;
            const w = ctx.measureText(text).width;
            const yy = above ? y - 9 : y + 9;
            ctx.fillStyle = alpha(tk.bg, 0.85);
            ctx.fillRect(x0 + 4, yy - 7, w + 8, 14);
            ctx.fillStyle = color;
            ctx.fillText(text, x0 + 8, yy + 0.5);
          };
          const long = s.long;
          tag(ye, `${long ? 'Long' : 'Short'} ${fmt(s.entry, d)}${s.rr ? `  ·  ${s.rr.toFixed(1)}R` : ''}  ·  ${s.stage}`, tk.text, !long);
          tag(ys, `Stop ${fmt(s.stop, d)}  −${fmt(risk, d)}`, tk.bear, !long ? true : false);
          s.targets.forEach((t, i) => {
            const yt = c.y(t.price);
            if (yt === null) return;
            hline(ctx, x0, xr, yt, alpha(tk.bull, i === 0 ? 1 : 0.6), i === 0 ? [] : [4, 3]);
            const r = risk ? Math.abs(t.price - s.entry) / risk : 0;
            tag(yt, `${t.label || `T${i + 1}`} ${fmt(t.price, d)}  ${r.toFixed(1)}R`, tk.bull, long);
          });
          if (s.sweep) {
            const sx = c.x(s.sweep.i);
            const sy = c.y(s.sweep.price);
            if (sx !== null && sy !== null) {
              ctx.strokeStyle = tk.text;
              ctx.lineWidth = 1.25;
              ctx.beginPath();
              ctx.arc(sx, sy, 5, 0, Math.PI * 2);
              ctx.stroke();
              ctx.font = FONT_SANS;
              ctx.fillStyle = tk.muted;
              ctx.textBaseline = long ? 'top' : 'bottom';
              ctx.fillText(s.sweep.label, sx - 12, long ? sy + 8 : sy - 8);
            }
          }
        }
      }

      // Right-edge level labels, de-overlapped.
      labels.sort((a, b) => a.y - b.y);
      const placed: number[] = [];
      const minGap = 16;
      for (const lb of labels) {
        let y = lb.y;
        const prev = placed[placed.length - 1];
        if (prev !== undefined && y - prev < minGap) {
          if (lb.prio < 1 && Math.abs(lb.y - prev) < 6) continue;
          y = prev + minGap;
        }
        if (y < 8 || y > H - 8) continue;
        placed.push(y);
        ctx.font = FONT;
        const w = ctx.measureText(lb.text).width + 8;
        pill(ctx, W - w - 6, y, lb.text, lb.fg, lb.bg, lb.border, lb.strike);
      }
    });
  }
}

class View implements IPrimitivePaneView {
  constructor(
    private r: IPrimitivePaneRenderer,
    private z: 'bottom' | 'normal' | 'top',
  ) {}
  zOrder() {
    return this.z;
  }
  renderer() {
    return this.r;
  }
}

class AxisLabel implements ISeriesPrimitiveAxisView {
  constructor(
    private o: ModelOverlay,
    private price: number,
    private label: string,
    private bg: string,
    private fg: string,
  ) {}
  coordinate() {
    return this.o.ctx?.y(this.price) ?? -100;
  }
  text() {
    return this.label;
  }
  textColor() {
    return this.fg;
  }
  backColor() {
    return this.bg;
  }
  visible() {
    return true;
  }
  tickVisible() {
    return true;
  }
}

export class ModelOverlay implements ISeriesPrimitive<Time> {
  model: OverlayModel = EMPTY_MODEL;
  tokens: ChartTokens;
  toggles: OverlayToggles = { sessions: true, levels: true, fvgs: true, structure: true, setups: true };
  ctx: Ctx | null = null;
  private request: (() => void) | null = null;
  private views: IPrimitivePaneView[];
  private axis: ISeriesPrimitiveAxisView[] = [];

  constructor(tokens: ChartTokens) {
    this.tokens = tokens;
    this.views = [new View(new BackgroundRenderer(this), 'bottom'), new View(new TopRenderer(this), 'top')];
  }

  attached(p: SeriesAttachedParameter<Time>) {
    this.ctx = new Ctx(p.chart as IChartApi, p.series as ISeriesApi<SeriesType>);
    this.request = p.requestUpdate;
  }
  detached() {
    this.ctx = null;
    this.request = null;
  }
  paneViews() {
    return this.views;
  }
  priceAxisViews() {
    return this.axis;
  }
  updateAllViews() {}

  barHalfWidth(): number {
    const c = this.ctx;
    if (!c) return 3;
    const a = c.x(0);
    const b = c.x(1);
    if (a === null || b === null) return 3;
    return Math.max(1, (b - a) / 2);
  }

  set(model: OverlayModel, toggles?: OverlayToggles, tokens?: ChartTokens) {
    this.model = model;
    if (toggles) this.toggles = toggles;
    if (tokens) this.tokens = tokens;
    const f = model.setups.find((s) => s.focused);
    const tk = this.tokens;
    const d = model.decimals;
    this.axis =
      f && this.toggles.setups
        ? [
            new AxisLabel(this, f.entry, fmt(f.entry, d), tk.text, tk.bg),
            new AxisLabel(this, f.stop, fmt(f.stop, d), tk.bear, '#ffffff'),
            ...(f.targets[0] ? [new AxisLabel(this, f.targets[0].price, fmt(f.targets[0].price, d), tk.bull, '#ffffff')] : []),
          ]
        : [];
    this.request?.();
  }
}
