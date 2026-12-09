'use client';
import Link from 'next/link';
import { Badge, Icon, Meter, Tooltip, cn } from '@/components/ui';
import type { Adherence } from '@/features/trades/lib/adherence';
import { fmtPf, fmtR, money, pct, tone } from '@/features/trades/lib/format';
import type { Stats } from '@/features/trades/lib/stats';
import { zonedParts } from '@/features/trades/lib/time';

const HOW =
  'A trade is in the model when it was logged from a setup, or when a detected setup on the same root (NQ/MNQ → NQ, ES/MES → ES) and direction was live at its entry time (sweep → outcome, ±5 min). Valid setups are ones price actually triggered.';

function Row({ label, a, b, fmt, better }: { label: string; a: number | null; b: number | null; fmt: (v: number) => string; better?: 'higher' | 'lower' }) {
  const win = better && a != null && b != null && a !== b ? ((better === 'higher' ? a > b : a < b) ? 'a' : 'b') : null;
  const cell = (v: number | null, side: 'a' | 'b', money?: boolean) => (
    <td className={cn('num px-3 text-right', win === side && 'font-medium text-text', win && win !== side && 'text-muted', money && v != null && tone(v) === 'pos' && 'text-bull', money && v != null && tone(v) === 'neg' && 'text-bear')}>{v == null ? '—' : fmt(v)}</td>
  );
  const isMoney = label === 'Net P&L' || label === 'Expectancy';
  return (
    <tr className="h-7 hairline-b">
      <th scope="row" className="px-3 text-left text-12 font-normal text-muted">
        {label}
      </th>
      {cell(a, 'a', isMoney)}
      {cell(b, 'b', isMoney)}
    </tr>
  );
}

function rows(s: Stats) {
  return { n: s.n, net: s.n ? s.net : null, wr: s.w + s.l ? s.wr : null, pf: s.n ? (s.pf === Infinity ? 99 : s.pf) : null, exp: s.n ? s.exp : null, ar: s.ar };
}

/** Model adherence: performance inside vs outside the TJR model, and valid setups taken vs skipped. */
export function AdherencePanel({ a, tz, loading }: { a: Adherence; tz: string; loading?: boolean }) {
  const i = rows(a.inStats), o = rows(a.outStats);
  const checkable = a.inModel.length + a.outside.length;
  return (
    <div className="grid grid-cols-1 gap-px bg-line lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <div className="bg-bg">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5">
          <div className="flex min-w-40 flex-1 flex-col gap-1">
            <span className="label-caps flex items-center gap-1">
              Trades in model
              <Tooltip wide content={HOW}>
                <span tabIndex={0} className="inline-flex cursor-help text-faint" aria-label="How trades are matched">
                  <Icon name="info" size={12} />
                </span>
              </Tooltip>
            </span>
            <Meter value={a.inModel.length} max={Math.max(1, checkable)} tone="accent" valueText={a.adherenceRate == null ? '—' : `${a.inModel.length}/${checkable} · ${pct(a.adherenceRate)}`} />
          </div>
          <div className="flex min-w-40 flex-1 flex-col gap-1">
            <span className="label-caps">Valid setups taken</span>
            <Meter value={a.taken.filter((s) => a.validSetups.includes(s)).length} max={Math.max(1, a.validSetups.length)} tone="accent" valueText={a.takeRate == null ? (loading ? '…' : 'none detected') : `${a.validSetups.length - a.skipped.length}/${a.validSetups.length} · ${pct(a.takeRate)}`} />
          </div>
        </div>
        <table className="w-full border-collapse text-12">
          <thead>
            <tr className="h-7 text-11 uppercase tracking-[0.05em] text-muted hairline-b hairline-t">
              <th className="px-3 text-left font-medium" />
              <th className="px-3 text-right font-medium">In model</th>
              <th className="px-3 text-right font-medium">Outside</th>
            </tr>
          </thead>
          <tbody>
            <Row label="Trades" a={i.n} b={o.n} fmt={(v) => String(v)} />
            <Row label="Net P&L" a={i.net} b={o.net} fmt={(v) => money(v)} better="higher" />
            <Row label="Win rate" a={i.wr} b={o.wr} fmt={pct} better="higher" />
            <Row label="Profit factor" a={i.pf} b={o.pf} fmt={(v) => (v >= 99 ? '∞' : fmtPf(v))} better="higher" />
            <Row label="Expectancy" a={i.exp} b={o.exp} fmt={(v) => money(v)} better="higher" />
            <Row label="Avg R" a={i.ar} b={o.ar} fmt={(v) => fmtR(v)} better="higher" />
          </tbody>
        </table>
        {a.unchecked.length ? <p className="num px-3 py-2 text-11 text-faint">{a.unchecked.length} trade{a.unchecked.length > 1 ? 's' : ''} not checked (other instruments or no entry time).</p> : null}
      </div>
      <div className="bg-bg">
        <div className="flex h-9 items-center gap-2 px-3 hairline-b">
          <span className="label-caps">Skipped valid setups</span>
          <span className="num text-11 text-faint">{a.skipped.length}</span>
          {a.skipped.length ? (
            <span className={cn('num ml-auto text-12', a.skippedR > 0 ? 'text-bull' : a.skippedR < 0 ? 'text-bear' : 'text-muted')} title="Outcome at the model's entry with 1R risk">
              {fmtR(a.skippedR, 1)} left on the table
            </span>
          ) : null}
        </div>
        {a.skipped.length ? (
          <ul className="max-h-64 overflow-y-auto">
            {a.skipped.slice(0, 40).map(({ setup: s, r }) => {
              const p = zonedParts(s.sweep?.t ?? s.createdAt, tz);
              return (
                <li key={s.id}>
                  <Link href={`/setups/${encodeURIComponent(s.id)}`} className="flex h-8 items-center gap-2 px-3 text-12 hairline-b hover:bg-hover">
                    <span className="num w-24 shrink-0 text-muted">
                      {p.date.slice(5)} {p.time}
                    </span>
                    <span className="num w-8 shrink-0 font-medium">{s.root}</span>
                    <span className={cn('num w-12 shrink-0 text-11', s.direction === 'long' ? 'text-bull' : 'text-bear')}>{s.direction.toUpperCase()}</span>
                    <span className="min-w-0 flex-1 truncate text-muted">{s.sweep.level.kind.replace('_', ' ')} sweep</span>
                    <Badge tone={s.stage === 'won' ? 'bull' : s.stage === 'lost' ? 'bear' : 'muted'}>{s.stage}</Badge>
                    <span className="num w-14 text-right">{r == null ? '—' : fmtR(r, 1)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-3 py-4 text-12 text-muted">{a.validSetups.length ? 'You took every valid setup in this period.' : loading ? 'Loading detected setups…' : 'No triggered setups were detected in this period. Setups come from the scanner (or the replay in demo mode).'}</p>
        )}
      </div>
    </div>
  );
}
