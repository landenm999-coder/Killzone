'use client';
import { useCallback, useEffect, useState } from 'react';
import type { DataQuality, UserSettings } from '@kz/core';
import { isDemo } from '@/lib/api';
import {
  Button,
  Field,
  IconButton,
  Input,
  Panel,
  QUALITY_META,
  QualityBadge,
  Skeleton,
  cn,
  fmtAgo,
  fmtDuration,
  toast,
} from '@/components/ui';

interface Feed {
  id: string;
  label: string;
  source: string;
  quality: DataQuality;
  lastT?: number;
  lagMs?: number;
  ok?: boolean;
  note?: string;
}

/** Expected feeds (SPEC §2). Health data, when available, overlays these. */
const BASE: Feed[] = [
  { id: 'NQ=F', label: 'NQ', source: 'Yahoo futures', quality: 'delayed' },
  { id: 'ES=F', label: 'ES', source: 'Yahoo futures', quality: 'delayed' },
  { id: 'QQQ', label: 'QQQ', source: 'Yahoo last sale', quality: 'realtime' },
  { id: 'SPY', label: 'SPY', source: 'Yahoo last sale', quality: 'realtime' },
];

/** Tolerant parse of GET /api/health: { feeds: [...] } or { feeds: { [symbol]: {...} } } or a bare map. */
function parseHealth(json: unknown): Partial<Feed>[] {
  const root = (json && typeof json === 'object' ? json : {}) as Record<string, unknown>;
  const src = (root.feeds ?? root.sources ?? root) as unknown;
  const entries: [string | undefined, Record<string, unknown>][] = Array.isArray(src)
    ? src.map((x) => [undefined, x as Record<string, unknown>])
    : Object.entries((src ?? {}) as Record<string, unknown>).filter(([, v]) => v && typeof v === 'object').map(([k, v]) => [k, v as Record<string, unknown>]);
  const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v ? Date.parse(v) || Number(v) || undefined : undefined);
  return entries.map(([k, v]) => ({
    id: String(v.symbol ?? v.feed ?? v.id ?? k ?? ''),
    quality: (v.quality as DataQuality) ?? undefined,
    lastT: num(v.lastBarT ?? v.lastT ?? v.last ?? v.t),
    lagMs: num(v.lagMs ?? v.lag),
    ok: typeof v.ok === 'boolean' ? v.ok : v.status ? v.status === 'ok' : undefined,
    note: typeof v.error === 'string' ? v.error : typeof v.note === 'string' ? v.note : undefined,
  }));
}

export function DataSourcesCard({ settings, onSaveKey, now }: { settings: UserSettings; onSaveKey: (key: string) => Promise<unknown>; now: number }) {
  const demo = isDemo();
  const [feeds, setFeeds] = useState<Feed[] | null>(null);
  const [healthErr, setHealthErr] = useState<string | null>(null);
  const [key, setKey] = useState(settings.data.finnhubKey ?? '');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (demo) {
      setFeeds(BASE.map((f) => ({ ...f, source: 'Fixture replay', quality: 'replay' })));
      return;
    }
    setFeeds(null);
    setHealthErr(null);
    try {
      const res = await fetch('/api/health', { cache: 'no-store' });
      if (!res.ok) throw new Error(`Health check failed (${res.status})`);
      const parsed = parseHealth(await res.json());
      setFeeds(BASE.map((f) => ({ ...f, ...Object.fromEntries(Object.entries(parsed.find((p) => p.id === f.id) ?? {}).filter(([, v]) => v !== undefined)) })));
    } catch (e) {
      setHealthErr(e instanceof Error ? e.message : 'Health check failed');
      setFeeds(BASE);
    }
  }, [demo]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => setKey(settings.data.finnhubKey ?? ''), [settings.data.finnhubKey]);

  const dirty = key.trim() !== (settings.data.finnhubKey ?? '');
  const save = async () => {
    setSaving(true);
    try {
      await onSaveKey(key.trim());
      toast({ title: key.trim() ? 'Finnhub key saved' : 'Finnhub key removed', body: key.trim() ? 'The desk streams QQQ/SPY ticks next time it opens.' : 'The desk falls back to polling every 15 s.' });
    } finally {
      setSaving(false);
    }
  };

  const hasKey = !!settings.data.finnhubKey;

  return (
    <Panel
      title="Data sources"
      meta={demo ? 'demo' : undefined}
      flush
      actions={!demo ? <IconButton size="sm" icon="refresh" label="Refresh status" onClick={() => void load()} /> : null}
    >
      <div className="@container">
      <div className="grid @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-line">
      <div className="min-w-0">
      <ul className="flex flex-col">
        {feeds
          ? feeds.map((f) => (
              <li key={f.id} className="flex items-center gap-2 px-3 py-1.5 hairline-b">
                <span className="num w-11 shrink-0 text-12 font-medium">{f.label}</span>
                <span className="min-w-0 flex-1 truncate text-12 text-muted">{f.note ?? f.source}</span>
                <span className={cn('num shrink-0 text-11', f.ok === false ? 'text-bear' : 'text-faint')}>
                  {f.lastT ? fmtAgo(f.lastT, now) : f.lagMs ? `lag ${fmtDuration(f.lagMs)}` : demo ? 'local' : '—'}
                </span>
                <QualityBadge quality={f.quality} compact />
              </li>
            ))
          : Array.from({ length: 4 }, (_, i) => (
              <li key={i} className="px-3 py-2 hairline-b">
                <Skeleton className="h-3 w-full" />
              </li>
            ))}
        <li className="flex items-center gap-2 px-3 py-1.5 hairline-b">
          <span className="num w-11 shrink-0 text-12 font-medium">WS</span>
          <span className="min-w-0 flex-1 truncate text-12 text-muted">Finnhub ticks, in this browser</span>
          <span className="shrink-0 text-11 text-faint">{hasKey ? 'key set' : 'no key · polling 15 s'}</span>
          <QualityBadge quality={hasKey ? 'realtime' : 'delayed'} compact />
        </li>
      </ul>
      {healthErr ? (
        <p className="flex items-center gap-2 px-3 py-1.5 text-12 text-muted hairline-b">
          <span className="min-w-0 flex-1">Live status unavailable: {healthErr}</span>
          <Button size="sm" variant="ghost" icon="refresh" onClick={() => void load()}>
            Retry
          </Button>
        </p>
      ) : null}
      </div>
      <div className="min-w-0">
      <div className="flex flex-col gap-2 px-3 py-3 hairline-b">
        <Field
          label="Finnhub API key"
          hint={
            <>
              Free key from finnhub.io. Used only in your browser to stream QQQ/SPY trades, which drive the synthetic NQ/ES candle tick by tick.
            </>
          }
        >
          {(id) => (
            <div className="flex gap-2">
              <Input
                id={id}
                className="min-w-0 flex-1"
                type={show ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                placeholder="Not set"
                value={key}
                onChange={(e) => setKey(e.target.value)}
                suffix={
                  <button type="button" className="pointer-events-auto text-11 text-muted hover:text-text" onClick={() => setShow((s) => !s)}>
                    {show ? 'Hide' : 'Show'}
                  </button>
                }
              />
              <Button size="md" onClick={save} disabled={!dirty} loading={saving}>
                Save
              </Button>
            </div>
          )}
        </Field>
      </div>

      <dl className="flex flex-col gap-2 px-3 py-3 text-12">
        {(['synthetic', 'delayed', 'realtime'] as const).map((q) => (
          <div key={q} className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-2">
            <dt>
              <QualityBadge quality={q} noTooltip />
            </dt>
            <dd className="text-muted">{QUALITY_META[q].explain}</dd>
          </div>
        ))}
      </dl>
      </div>
      </div>
      </div>
    </Panel>
  );
}
