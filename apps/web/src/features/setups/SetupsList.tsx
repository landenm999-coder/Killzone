'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Root, Setup, SetupStage } from '@kz/core';
import { ACTIVE_STAGES } from '@kz/core';
import * as api from '@/lib/api';
import {
  EmptyState,
  ErrorState,
  Input,
  QualityBadge,
  Segmented,
  Select,
  Stat,
  StatStrip,
  Table,
  fmtDate,
  fmtPrice,
  fmtR,
  fmtTime,
  type Column,
} from '@/components/ui';
import { PageHeader, useAlerts } from '@/components/shell';
import { useNow } from '@/hooks/useNow';
import { LEVEL_LABEL } from '@/features/chart/model';
import { DirBadge, StageBadge } from './SetupCard';
import { SESSION_LABEL } from './meta';

type StageFilter = 'all' | 'active' | 'triggered' | 'closed';
type Outcome = 'all' | 'won' | 'lost' | 'none';
type Range = '1' | '7' | '30' | 'all';

const DAY = 86_400_000;

/** R achieved by a resolved setup: won → +R:R to T1, lost → −1. */
export function setupR(s: Setup): number | null {
  if (s.stage === 'won') return s.rr ?? null;
  if (s.stage === 'lost') return -1;
  return null;
}

const wasTriggered = (s: Setup) => s.stage === 'triggered' || s.stage === 'won' || s.stage === 'lost';

export function SetupsList() {
  const router = useRouter();
  const now = useNow(60_000);
  const alerts = useAlerts();
  const [rows, setRows] = useState<Setup[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [stage, setStage] = useState<StageFilter>('all');
  const [root, setRoot] = useState<'all' | Root>('all');
  const [session, setSession] = useState<string>('all');
  const [minScore, setMinScore] = useState<string>('0');
  const [outcome, setOutcome] = useState<Outcome>('all');
  const [range, setRange] = useState<Range>('7');
  const [q, setQ] = useState('');

  const load = useCallback(() => {
    setError(null);
    api
      .listSetups()
      .then(setRows)
      .catch((e) => setError(e));
  }, []);
  // Reload when new alerts arrive (stage transitions).
  useEffect(() => {
    load();
  }, [load, alerts.length]);

  const filtered = useMemo(() => {
    if (!rows) return [];
    const from = range === 'all' || !now ? -Infinity : now - Number(range) * DAY;
    const ql = q.trim().toLowerCase();
    return rows.filter((s) => {
      if (s.createdAt < from) return false;
      if (root !== 'all' && s.root !== root) return false;
      if (session !== 'all' && s.session !== session) return false;
      if (s.score < Number(minScore)) return false;
      if (stage === 'active' && !(ACTIVE_STAGES as readonly string[]).includes(s.stage)) return false;
      if (stage === 'triggered' && !wasTriggered(s)) return false;
      if (stage === 'closed' && (ACTIVE_STAGES as readonly string[]).includes(s.stage)) return false;
      if (outcome === 'won' && s.stage !== 'won') return false;
      if (outcome === 'lost' && s.stage !== 'lost') return false;
      if (outcome === 'none' && (s.stage === 'won' || s.stage === 'lost')) return false;
      if (ql && !`${s.root} ${s.direction} ${LEVEL_LABEL[s.sweep.level.kind]} ${s.stage}`.toLowerCase().includes(ql)) return false;
      return true;
    });
  }, [rows, range, now, root, session, minScore, stage, outcome, q]);

  const stats = useMemo(() => {
    const trig = filtered.filter(wasTriggered);
    const won = filtered.filter((s) => s.stage === 'won').length;
    const lost = filtered.filter((s) => s.stage === 'lost').length;
    const rs = filtered.map(setupR).filter((r): r is number => r !== null);
    return {
      count: filtered.length,
      trigPct: filtered.length ? (trig.length / filtered.length) * 100 : null,
      trig: trig.length,
      winPct: won + lost ? (won / (won + lost)) * 100 : null,
      won,
      lost,
      avgR: rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null,
      sumR: rs.reduce((a, b) => a + b, 0),
    };
  }, [filtered]);

  const cols: Column<Setup>[] = [
    {
      key: 't',
      header: 'Time',
      width: 112,
      sortValue: (s) => s.createdAt,
      cell: (s) => (
        <span className="num text-muted">
          <span className="max-sm:hidden">{fmtDate(s.createdAt)} </span>
          {fmtTime(s.createdAt)}
        </span>
      ),
    },
    { key: 'root', header: 'Root', width: 56, sortValue: (s) => s.root, cell: (s) => <span className="num font-medium">{s.root}</span> },
    { key: 'dir', header: 'Side', width: 64, sortValue: (s) => s.direction, cell: (s) => <DirBadge s={s} /> },
    { key: 'level', header: 'Swept', sortValue: (s) => s.sweep.level.kind, cell: (s) => <span className="num">{LEVEL_LABEL[s.sweep.level.kind]}</span> },
    { key: 'session', header: 'Session', hideBelow: 'md', sortValue: (s) => s.session ?? '', cell: (s) => <span className="text-muted">{s.session ? SESSION_LABEL[s.session] : '—'}</span> },
    { key: 'stage', header: 'Stage', sortValue: (s) => s.stage, cell: (s) => <StageBadge stage={s.stage} /> },
    { key: 'score', header: 'Score', numeric: true, width: 64, sortValue: (s) => s.score, cell: (s) => <span className={s.score >= 70 ? 'text-text' : 'text-muted'}>{s.score}</span> },
    { key: 'entry', header: 'Entry', numeric: true, hideBelow: 'lg', sortValue: (s) => s.entry, cell: (s) => fmtPrice(s.entry) },
    { key: 'stop', header: 'Stop', numeric: true, hideBelow: 'lg', cell: (s) => fmtPrice(s.stop) },
    { key: 'rr', header: 'R:R', numeric: true, hideBelow: 'sm', sortValue: (s) => s.rr, cell: (s) => (s.rr ? s.rr.toFixed(1) : '—') },
    {
      key: 'r',
      header: 'Result',
      numeric: true,
      sortValue: (s) => setupR(s),
      cell: (s) => {
        const r = setupR(s);
        return r === null ? <span className="text-faint">—</span> : <span className={r > 0 ? 'text-bull' : 'text-bear'}>{fmtR(r)}</span>;
      },
    },
    { key: 'q', header: 'Data', hideBelow: 'md', width: 72, cell: (s) => <QualityBadge quality={s.quality} compact noTooltip /> },
  ];

  const sessionOpts = [{ value: 'all', label: 'All sessions' }, ...Object.entries(SESSION_LABEL).map(([value, label]) => ({ value, label }))];
  const anyFilter = stage !== 'all' || root !== 'all' || session !== 'all' || minScore !== '0' || outcome !== 'all' || q;

  return (
    <div className="flex min-h-0 flex-col">
      <PageHeader
        title="Setups"
        meta={rows ? `${filtered.length} of ${rows.length}` : undefined}
        actions={<Input data-search icon="search" size="sm" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} className="w-40" aria-label="Search setups" />}
      />
      <div className="flex flex-wrap items-center gap-2 border-b border-line px-3 py-2 sm:px-4">
        <Segmented
          label="Stage"
          size="sm"
          value={stage}
          onChange={setStage}
          options={[
            { value: 'all', label: 'All' },
            { value: 'active', label: 'Active' },
            { value: 'triggered', label: 'Triggered' },
            { value: 'closed', label: 'Closed' },
          ]}
        />
        <Segmented
          label="Root"
          size="sm"
          mono
          value={root}
          onChange={setRoot}
          options={[
            { value: 'all', label: 'All' },
            { value: 'NQ', label: 'NQ' },
            { value: 'ES', label: 'ES' },
          ]}
        />
        <Select size="sm" aria-label="Session" value={session} onChange={setSession} options={sessionOpts} className="w-32" />
        <Select
          size="sm"
          aria-label="Minimum score"
          value={minScore}
          onChange={setMinScore}
          className="w-28"
          options={[
            { value: '0', label: 'Any score' },
            { value: '50', label: 'Score 50+' },
            { value: '70', label: 'Score 70+' },
            { value: '85', label: 'Score 85+' },
          ]}
        />
        <Select
          size="sm"
          aria-label="Outcome"
          value={outcome}
          onChange={setOutcome}
          className="w-32"
          options={[
            { value: 'all', label: 'Any outcome' },
            { value: 'won', label: 'Won' },
            { value: 'lost', label: 'Lost' },
            { value: 'none', label: 'No result' },
          ]}
        />
        <Segmented
          label="Date range"
          size="sm"
          value={range}
          onChange={setRange}
          options={[
            { value: '1', label: '24h' },
            { value: '7', label: '7d' },
            { value: '30', label: '30d' },
            { value: 'all', label: 'All' },
          ]}
        />
      </div>
      <StatStrip className="border-b border-line">
        <Stat label="Setups" value={rows ? stats.count : '—'} size="sm" />
        <Stat
          label="Triggered"
          value={stats.trigPct === null ? '—' : `${stats.trigPct.toFixed(0)}%`}
          sub={`${stats.trig} of ${stats.count}`}
          size="sm"
          help="Share of setups where price traded into the entry zone."
        />
        <Stat
          label="Win rate"
          value={stats.winPct === null ? '—' : `${stats.winPct.toFixed(0)}%`}
          sub={`${stats.won}W ${stats.lost}L`}
          size="sm"
          help="Won ÷ (won + lost) among triggered setups. Target 1 vs stop, bar-level, stop first if both in one bar."
        />
        <Stat
          label="Avg R"
          value={stats.avgR === null ? '—' : fmtR(stats.avgR, 2)}
          tone={stats.avgR === null ? undefined : stats.avgR > 0 ? 'bull' : 'bear'}
          sub={`${fmtR(stats.sumR)} total`}
          size="sm"
          help="Average result per resolved setup: winners at their R:R to target 1, losers at −1R."
        />
      </StatStrip>
      {error ? (
        <ErrorState title="Couldn’t load setups" error={error} onRetry={load} />
      ) : (
        <Table
          columns={cols}
          rows={filtered}
          rowKey={(s) => s.id}
          loading={!rows}
          defaultSort={{ key: 't', dir: 'desc' }}
          onRowClick={(s) => router.push(`/setups/${encodeURIComponent(s.id)}`)}
          rowClassName={(s) => (s.stage === 'invalidated' || s.stage === 'expired' ? 'text-muted' : undefined)}
          empty={
            anyFilter ? (
              <EmptyState icon="filter" title="No setups match these filters" body="Widen the date range or clear a filter." />
            ) : (
              <EmptyState
                icon="setups"
                title="No setups detected yet"
                body="The engine logs every sweep → MSS → FVG sequence on NQ and ES here, with its outcome. Keep the desk open or let the scanner run during a killzone."
              />
            )
          }
        />
      )}
      {rows && rows.length > 0 ? (
        <p className="px-4 py-3 text-11 text-faint">
          Results are model outcomes (target 1 vs stop), not your trades. Your fills live in Trades.
        </p>
      ) : null}
    </div>
  );
}
