'use client';
import { useState } from 'react';
import { BROKERS, type BrokerDescriptor } from '@kz/broker';
import { Badge, Icon, Panel, Switch, Tooltip, cn, type Tone } from '@/components/ui';

const STATUS: Record<BrokerDescriptor['status'], { label: string; tone: Tone }> = {
  active: { label: 'Connected', tone: 'bull' },
  skeleton: { label: 'Available once funded', tone: 'muted' },
  stub: { label: 'Not built yet', tone: 'muted' },
  planned: { label: 'Not planned', tone: 'muted' },
};

export function BrokerCard({ orderEntry }: { orderEntry: boolean }) {
  const [open, setOpen] = useState<string | null>('projectx');
  return (
    <Panel title="Broker" flush>
      <ul className="flex flex-col">
        {BROKERS.filter((b) => b.id !== 'rithmic').map((b) => {
          const s = STATUS[b.status];
          const expanded = open === b.id && b.status !== 'active';
          return (
            <li key={b.id} className="hairline-b">
              <button
                type="button"
                aria-expanded={b.status === 'active' ? undefined : expanded}
                disabled={b.status === 'active'}
                onClick={() => setOpen(expanded ? null : b.id)}
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-hover disabled:hover:bg-transparent"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-13 font-medium">{b.label}</span>
                  <span className="block truncate text-12 text-muted">{b.summary}</span>
                </span>
                <Badge tone={s.tone} dot={b.status === 'active'}>
                  {b.status === 'active' ? 'Active' : s.label}
                </Badge>
                {b.status !== 'active' ? (
                  <Icon name="chevron-down" size={14} className={cn('shrink-0 text-faint transition-transform', expanded && 'rotate-180')} />
                ) : null}
              </button>
              {expanded ? (
                <div className="grid gap-3 px-3 pb-3 text-12 sm:grid-cols-2">
                  <div>
                    <p className="label-caps mb-1">What you’ll need</p>
                    <ol className="flex list-decimal flex-col gap-0.5 pl-4 text-muted">
                      {b.needs.map((n) => (
                        <li key={n}>{n}</li>
                      ))}
                    </ol>
                  </div>
                  <div>
                    <p className="label-caps mb-1">What happens</p>
                    <ul className="flex flex-col gap-0.5 text-muted">
                      {b.provides.map((n) => (
                        <li key={n} className="flex gap-1.5">
                          <span aria-hidden className="text-faint">–</span>
                          {n}
                        </li>
                      ))}
                    </ul>
                  </div>
                  {b.firms.length ? <p className="text-11 text-faint sm:col-span-2">Firms: {b.firms.join(', ')} (verify with the firm).</p> : null}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
      <div className="flex items-start gap-3 px-3 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-13 font-medium">
            <Icon name="lock" size={14} className="text-faint" />
            Order entry
          </p>
          <p className="text-12 text-muted">
            Off. Killzone sends alerts, never orders on its own. Once a broker is connected, each order needs a tap to confirm and must pass your risk rules.
          </p>
        </div>
        <Tooltip content="Available after a broker is connected">
          <span tabIndex={0}>
            <Switch checked={orderEntry} onChange={() => undefined} disabled label={<span className="sr-only">Order entry</span>} />
          </span>
        </Tooltip>
      </div>
      <p className="px-3 pb-2.5 text-11 text-faint">Step-by-step path to a funded account: docs/FUNDED.md.</p>
    </Panel>
  );
}
