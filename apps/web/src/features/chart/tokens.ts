'use client';
/** Read design tokens from CSS so canvas drawing follows the active theme. */
export interface ChartTokens {
  bg: string;
  panel: string;
  raised: string;
  line: string;
  lineStrong: string;
  text: string;
  muted: string;
  faint: string;
  bull: string;
  bear: string;
  accent: string;
  warn: string;
  dark: boolean;
}

export function readTokens(): ChartTokens {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(n).trim() || '#888888';
  const bg = v('--bg');
  return {
    bg,
    panel: v('--panel'),
    raised: v('--raised'),
    line: v('--line'),
    lineStrong: v('--line-strong'),
    text: v('--text'),
    muted: v('--muted'),
    faint: v('--faint'),
    bull: v('--bull'),
    bear: v('--bear'),
    accent: v('--accent'),
    warn: v('--warn'),
    dark: luminance(bg) < 0.4,
  };
}

function hexToRgb(hex: string): [number, number, number] {
  let h = hex.replace('#', '');
  if (h.length === 3) h = h.split('').map((c) => c + c).join('');
  const n = parseInt(h.slice(0, 6), 16);
  if (Number.isNaN(n)) return [136, 136, 136];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** Token colour at an alpha: alpha('#2bb673', .2) → rgba(...) */
export function alpha(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
