'use client';
import { useState } from 'react';
import type { Account } from '@kz/core';
import { Badge, Button, Input, Select, cn } from '@/components/ui';
import { activeFilterCount, type TradeFilter } from '../lib/filters';

const RESULTS = [
  { value: '', label: 'All results' },
  { value: 'win', label: 'Winners' },
  { value: 'loss', label: 'Losers' },
  { value: 'scratch', label: 'Scratches' },
  { value: 'mistake', label: 'Has a mistake' },
  { value: 'clean', label: 'No mistakes' },
];
const SOURCES = [
  { value: '', label: 'Any source' },
  { value: 'manual', label: 'Manual' },
  { value: 'csv', label: 'CSV import' },
  { value: 'setup', label: 'From setup' },
  { value: 'screenshot', label: 'Screenshot' },
  { value: 'broker', label: 'Broker' },
];
const SIDES = [
  { value: '', label: 'Long & short' },
  { value: 'Long', label: 'Long' },
  { value: 'Short', label: 'Short' },
];

export function FilterBar({
  f,
  onChange,
  setups,
  mistakes,
  symbols,
  accounts,
  searchId,
}: {
  f: TradeFilter;
  onChange: (f: TradeFilter) => void;
  setups: string[];
  mistakes: string[];
  symbols: string[];
  accounts: Account[];
  searchId?: string;
}) {
  const extra = (['mistake', 'from', 'to', 'account', 'source', 'symbol', 'side'] as const).filter((k) => !!f[k]).length;
  const [more, setMore] = useState(extra > 0);
  const n = activeFilterCount(f);
  const set = (p: Partial<TradeFilter>) => onChange({ ...f, ...p });

  return (
    <div className="flex flex-col gap-2 px-4 py-2.5 hairline-b max-sm:px-3">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          id={searchId}
          icon="search"
          type="search"
          aria-label="Search trades"
          placeholder="Search trades"
          value={f.q ?? ''}
          onChange={(e) => set({ q: e.target.value })}
          className="w-full sm:w-72"
        />
        <Select
          aria-label="Setup"
          className="min-w-0 flex-1 sm:w-48 sm:flex-none"
          value={f.setup ?? ''}
          onChange={(v) => set({ setup: v })}
          options={[{ value: '', label: 'All setups' }, { value: '__none', label: 'Untagged' }, ...setups.map((s) => ({ value: s, label: s }))]}
        />
        <Select aria-label="Result" className="min-w-0 flex-1 sm:w-40 sm:flex-none" value={f.result ?? ''} onChange={(v) => set({ result: v as TradeFilter['result'] })} options={RESULTS} />
        <Button variant="ghost" icon="filter" onClick={() => setMore((m) => !m)} aria-expanded={more} className={cn(more && 'text-text')}>
          More
          {extra ? <Badge tone="accent" mono>{extra}</Badge> : null}
        </Button>
        {n ? (
          <Button variant="ghost" onClick={() => onChange({})}>
            Clear
          </Button>
        ) : null}
      </div>
      {more ? (
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
          <Select aria-label="Mistake" className="sm:w-44" value={f.mistake ?? ''} onChange={(v) => set({ mistake: v })} options={[{ value: '', label: 'Any mistake' }, ...mistakes.map((m) => ({ value: m, label: m }))]} />
          <Select aria-label="Symbol" className="sm:w-32" value={f.symbol ?? ''} onChange={(v) => set({ symbol: v })} options={[{ value: '', label: 'All symbols' }, ...symbols.map((m) => ({ value: m, label: m }))]} />
          <Select aria-label="Side" className="sm:w-36" value={f.side ?? ''} onChange={(v) => set({ side: v as TradeFilter['side'] })} options={SIDES} />
          <Select aria-label="Source" className="sm:w-36" value={f.source ?? ''} onChange={(v) => set({ source: v as TradeFilter['source'] })} options={SOURCES} />
          {accounts.length ? (
            <Select
              aria-label="Account"
              className="sm:w-40"
              value={f.account ?? ''}
              onChange={(v) => set({ account: v })}
              options={[{ value: '', label: 'All accounts' }, ...accounts.map((a) => ({ value: a.id, label: a.name })), { value: '__none', label: 'No account' }]}
            />
          ) : null}
          <div className="col-span-2 flex items-center gap-1.5">
            <Input type="date" aria-label="From date" value={f.from ?? ''} onChange={(e) => set({ from: e.target.value })} className="num min-w-0 flex-1 sm:w-36 sm:flex-none" />
            <span className="text-faint">–</span>
            <Input type="date" aria-label="To date" value={f.to ?? ''} onChange={(e) => set({ to: e.target.value })} className="num min-w-0 flex-1 sm:w-36 sm:flex-none" />
          </div>
        </div>
      ) : null}
    </div>
  );
}
