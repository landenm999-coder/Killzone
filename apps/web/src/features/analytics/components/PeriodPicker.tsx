'use client';
import { Input, Segmented } from '@/components/ui';
import { PERIODS, type Period, type PeriodKey } from '@/features/trades/lib/filters';

export function PeriodPicker({ value, onChange }: { value: Period; onChange: (p: Period) => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Segmented<PeriodKey>
        label="Period"
        mono
        value={value.key}
        onChange={(k) => onChange({ ...value, key: k })}
        options={PERIODS.map((p) => ({ value: p.key, label: p.label, ariaLabel: p.long }))}
      />
      {value.key === 'custom' ? (
        <div className="flex items-center gap-1.5">
          <Input type="date" aria-label="From" value={value.from ?? ''} onChange={(e) => onChange({ ...value, from: e.target.value })} className="num w-36" />
          <span className="text-faint">–</span>
          <Input type="date" aria-label="To" value={value.to ?? ''} onChange={(e) => onChange({ ...value, to: e.target.value })} className="num w-36" />
        </div>
      ) : null}
    </div>
  );
}
