'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import type { EngineSnapshot, QualifiedBar, Root, Setup, Timeframe } from '@kz/core';
import { runEngine, DEFAULT_ENGINE_CONFIG } from '@kz/engine';
import * as api from '@/lib/api';
import { Badge, Button, EmptyState, ErrorState, Icon, Panel, QualityBadge, Segmented, Skeleton, Stat, StatStrip, cn, fmtDateTime, fmtPrice, fmtPts, fmtTime } from '@/components/ui';
import { PageHeader, useInstrument, useSessions, useSettings, useShell, useSnapshot } from '@/components/shell';
import { ModelChart } from '@/features/chart';
import { prefillFromSetup } from '@/features/trades';
import { Checklist, DirBadge, StageBadge } from './SetupCard';
import { SESSION_LABEL, STAGE_META, setupStory } from './meta';

const H = 3_600_000;

function Timeline({ s, asOf, onPick }: { s: Setup; asOf: number | null; onPick: (t: number | null) => void }) {
  const events = [...s.events].sort((a, b) => a.t - b.t);
  return (
    <ol className="relative">
      {events.map((e, i) => {
        const active = asOf !== null && Math.abs(asOf - e.t) < 1;
        const tone = STAGE_META[e.stage].tone;
        return (
          <li key={`${e.stage}${e.t}`} className="relative flex gap-3 pb-3 last:pb-0">
            {i < events.length - 1 ? <span aria-hidden className="absolute left-[5px] top-4 h-[calc(100%-10px)] w-px bg-line" /> : null}
            <span
              aria-hidden
              className={cn(
                'relative mt-1 h-[11px] w-[11px] shrink-0 rounded-full border-2 border-panel',
                tone === 'bull' ? 'bg-bull' : tone === 'bear' ? 'bg-bear' : tone === 'warn' ? 'bg-warn' : 'bg-muted',
              )}
            />
            <button
              type="button"
              onClick={() => onPick(active ? null : e.t)}
              aria-pressed={active}
              className={cn('-mx-1.5 -my-0.5 min-w-0 flex-1 rounded-ctl px-1.5 py-0.5 text-left hover:bg-hover', active && 'bg-accent-soft hover:bg-accent-soft')}
            >
              <span className="flex items-center gap-2">
                <span className="text-13 font-medium">{STAGE_META[e.stage].label}</span>
                <span className="num text-11 text-muted">{fmtTime(e.t, { seconds: false })}</span>
                {e.price !== undefined ? <span className="num ml-auto text-12">{fmtPrice(e.price)}</span> : null}
              </span>
              <span className="block text-12 text-muted">{e.note}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function SetupDetail({ id }: { id: string }) {
  const liveSnap = useSnapshot();
  const settings = useSettings();
  const sessions = useSessions();
  const { openLogTrade } = useShell();
  const { setSymbol } = useInstrument();
  const [setup, setSetup] = useState<Setup | null | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [bars, setBars] = useState<QualifiedBar[] | null>(null);
  const [snap, setSnap] = useState<EngineSnapshot | null>(null);
  const [tf, setTf] = useState<Timeframe>('1m');
  const [asOf, setAsOf] = useState<number | null>(null);

  // Prefer the live engine's copy (fresh stage) and fall back to storage.
  const fromLive = liveSnap?.setups.find((s) => s.id === id) ?? null;
  const load = useCallback(() => {
    setError(null);
    api
      .getSetup(id)
      .then((s) => setSetup((cur) => s ?? cur ?? null))
      .catch((e) => setError(e));
  }, [id]);
  useEffect(load, [load]);
  const s = fromLive ?? setup ?? null;

  // Bars + engine snapshot around the setup.
  const root: Root | null = s?.root ?? null;
  const t0 = s ? s.sweep.t : 0;
  const tEnd = s ? (s.closedAt ?? s.updatedAt) : 0;
  useEffect(() => {
    if (!root || !t0) return;
    let dead = false;
    const from = t0 - 3 * 24 * H;
    const to = tEnd + 2 * H;
    Promise.all([api.getBars('NQ', '1m', from, to), api.getBars('ES', '1m', from, to)])
      .then(([nq, es]) => {
        if (dead) return;
        const mine = root === 'NQ' ? nq : es;
        setBars(mine.filter((b) => b.t >= t0 - 8 * H));
        // Let the page paint before the engine run.
        setTimeout(() => {
          if (dead) return;
          try {
            const config = settings?.engine ?? DEFAULT_ENGINE_CONFIG;
            setSnap(runEngine({ bars: { NQ: nq, ES: es }, config, asOf: Math.min(to, nq[nq.length - 1]?.t ?? to) }));
          } catch (e) {
            console.error(e);
          }
        }, 30);
      })
      .catch((e) => !dead && setError(e));
    return () => {
      dead = true;
    };
    // settings only matters for the first run
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [root, t0, tEnd]);

  const shownBars = useMemo(() => (bars && asOf !== null ? bars.filter((b) => b.t <= asOf) : bars), [bars, asOf]);
  const extra = useMemo(() => (s ? [s] : []), [s]);
  const range = useMemo(() => (s ? { from: s.sweep.t - 45 * 60_000, to: (s.closedAt ?? s.updatedAt) + 30 * 60_000 } : null), [s]);
  // Snapshot setups may include a different copy of this setup; drop it so the stored one draws.
  const snapNoSelf = useMemo(() => (snap ? { ...snap, setups: snap.setups.filter((x) => x.id !== id) } : null), [snap, id]);

  if (error && !s) return <ErrorState title="Couldn’t load this setup" error={error} onRetry={load} />;
  if (setup === undefined && !s)
    return (
      <div className="p-4">
        <Skeleton className="mb-3 h-5 w-64" />
        <Skeleton className="h-[420px] w-full" />
      </div>
    );
  if (!s)
    return (
      <EmptyState
        icon="setups"
        title="Setup not found"
        body="It may be from a demo replay that restarted, or it was removed. Detected setups are listed on the Setups page."
        action={
          <Link href="/setups" className="text-13 text-accent hover:underline">
            Back to setups
          </Link>
        }
      />
    );

  const risk = s.entry !== undefined && s.stop !== undefined ? Math.abs(s.entry - s.stop) : null;
  const tz = settings?.ui.timezone || 'America/New_York';
  const logTrade = () => openLogTrade(prefillFromSetup(s, tz, s.root));

  return (
    <div className="flex min-h-0 flex-col">
      <PageHeader
        title={
          <span className="flex items-center gap-2">
            <Link href="/setups" className="text-muted hover:text-text" aria-label="Back to setups">
              <Icon name="chevron-left" />
            </Link>
            <span className="num">{s.root}</span>
            <span>{s.direction === 'long' ? 'Long' : 'Short'}</span>
            <span className="font-normal text-muted">· {setupStory(s)}</span>
          </span>
        }
        actions={
          <>
            <Button
              size="md"
              variant="ghost"
              icon="desk"
              onClick={() => {
                setSymbol(s.root);
                location.assign(`/desk?setup=${encodeURIComponent(s.id)}`);
              }}
              className="max-sm:hidden"
            >
              Open on desk
            </Button>
            <Button variant="primary" icon="plus" onClick={logTrade}>
              Log trade from this setup
            </Button>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-2 pb-2.5">
          <DirBadge s={s} />
          <StageBadge stage={s.stage} />
          <QualityBadge quality={s.quality} />
          {s.confirmed ? <Badge tone="neutral">Confirmed on futures</Badge> : null}
          {s.diverged ? <Badge tone="warn">Diverged from futures</Badge> : null}
          <span className="num text-12 text-muted">
            {fmtDateTime(s.createdAt)} ET · {s.tf} · {s.session ? SESSION_LABEL[s.session] : 'Outside sessions'}
          </span>
        </div>
      </PageHeader>

      <div className="grid min-h-0 flex-1 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col border-line lg:border-r">
          <div className="flex h-10 items-center gap-2 px-3 hairline-b">
            <Segmented label="Timeframe" mono size="sm" value={tf} onChange={setTf} options={(['1m', '5m', '15m'] as Timeframe[]).map((t) => ({ value: t, label: t }))} />
            <span className="ml-auto truncate text-12 text-muted">
              {asOf !== null ? (
                <>
                  Replay as of <span className="num text-text">{fmtTime(asOf)}</span>
                  <button type="button" className="ml-2 text-accent hover:underline" onClick={() => setAsOf(null)}>
                    Show all
                  </button>
                </>
              ) : (
                'Pick a stage in the timeline to replay the chart to that moment'
              )}
            </span>
          </div>
          <div className="h-[52dvh] min-h-[340px] lg:h-[calc(100dvh-44px-82px-40px)] lg:min-h-[480px]">
            {shownBars ? (
              <ModelChart
                root={s.root}
                tf={tf}
                bars={shownBars}
                snapshot={snapNoSelf}
                sessions={sessions}
                focusSetupId={s.id}
                extraSetups={extra}
                asOf={asOf ?? undefined}
                focusRange={range}
                toolbar={false}
                className="h-full"
              />
            ) : (
              <Skeleton className="m-3 h-[calc(100%-24px)]" />
            )}
          </div>
        </div>

        <aside className="flex min-w-0 flex-col max-lg:border-t max-lg:border-line" aria-label="Setup details">
          <StatStrip className="border-b border-line">
            <Stat size="sm" label="Entry" value={fmtPrice(s.entry)} sub={s.entryZone ? `${s.entryZone.kind} ${fmtPrice(s.entryZone.bottom)}–${fmtPrice(s.entryZone.top)}` : undefined} />
            <Stat size="sm" label="Stop" value={fmtPrice(s.stop)} tone={s.stop !== undefined ? "bear" : undefined} sub={risk !== null ? `${fmtPts(-risk)} pts` : undefined} />
          </StatStrip>
          <StatStrip className="border-b border-line">
            <Stat size="sm" label="Target 1" value={fmtPrice(s.targets[0]?.price)} tone={s.targets[0] ? "bull" : undefined} sub={s.targets[0]?.label} />
            <Stat size="sm" label="R:R" value={s.rr ? `${s.rr.toFixed(1)}R` : '—'} sub={s.targets[1] ? `T2 ${fmtPrice(s.targets[1].price)}` : undefined} />
          </StatStrip>
          <StatStrip className="border-b border-line">
            <Stat size="sm" label="Score" value={s.score} sub={`bias ${s.bias}`} />
            <Stat
              size="sm"
              label="MFE / MAE"
              value={s.mfe !== undefined ? `${fmtPts(s.mfe)} / ${fmtPts(-(s.mae ?? 0))}` : '—'}
              help="Max favourable / adverse excursion after trigger, in points."
            />
          </StatStrip>
          <Panel title="TJR checklist" meta={`${s.scoreBreakdown.filter((x) => x.ok).length}/${s.scoreBreakdown.length}`}>
            <Checklist s={s} />
            {s.smt ? <p className="mt-2.5 text-12 text-muted">SMT: {s.smt.note}</p> : null}
          </Panel>
          <Panel title="Timeline" meta={`${s.events.length} events`} className="border-t border-line">
            <Timeline s={s} asOf={asOf} onPick={setAsOf} />
          </Panel>
        </aside>
      </div>
    </div>
  );
}
