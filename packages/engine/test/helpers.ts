import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MINUTE_MS, etDateTimeToEpoch, type QualifiedBar } from '@kz/core';

/** Build consecutive 1m bars from [o, h, l, c] rows. */
export function bars(t0: number, rows: [number, number, number, number][], stepMs = MINUTE_MS): QualifiedBar[] {
  return rows.map(([o, h, l, c], i) => ({ t: t0 + i * stepMs, o, h, l, c, v: 100, quality: 'replay' }));
}

/** Flat filler bars around a price. */
export function flat(t0: number, n: number, price: number, range = 1, stepMs = MINUTE_MS): QualifiedBar[] {
  return bars(t0, Array.from({ length: n }, () => [price, price + range / 2, price - range / 2, price] as [number, number, number, number]), stepMs);
}

export const et = (date: string, time: string) => etDateTimeToEpoch(date, time);

const ROOT = join(fileURLToPath(new URL('.', import.meta.url)), '../../../fixtures');

export interface ManifestPlant {
  id: string;
  tradingDate: string;
  root: 'NQ';
  tf: '1m';
  direction: 'long' | 'short';
  levelKind: string;
  levelPrice: number;
  sweepT: number;
  smt: boolean;
  flaggedByDefault: boolean;
  expected: { stages: string[]; final: string };
  entry: number | null;
  stop: number;
  zone: { top: number; bottom: number } | null;
  target1: number | null;
}

export interface Fixtures {
  manifest: { days: { tradingDate: string; file: string; start: number; end: number }[]; plants: ManifestPlant[] };
  NQ: QualifiedBar[];
  ES: QualifiedBar[];
  QQQ: QualifiedBar[];
  SPY: QualifiedBar[];
}

let cache: Fixtures | null = null;
export function loadFixtures(): Fixtures {
  if (cache) return cache;
  const manifest = JSON.parse(readFileSync(join(ROOT, 'manifest.json'), 'utf8'));
  const out: Fixtures = { manifest, NQ: [], ES: [], QQQ: [], SPY: [] };
  for (const d of manifest.days) {
    const f = JSON.parse(readFileSync(join(ROOT, d.file), 'utf8'));
    for (const k of ['NQ', 'ES', 'QQQ', 'SPY'] as const) out[k].push(...f.bars[k]);
  }
  cache = out;
  return out;
}
