'use client';
import type { SessionWindow } from '@kz/core';
import { Input, Switch, cn } from '@/components/ui';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
/** Minutes since 18:00 ET (the futures day starts at the 18:00 open). */
const fromOpen = (m: number) => (m - 18 * 60 + 1440) % 1440;
const TICKS = [18, 20, 22, 0, 2, 4, 6, 8, 10, 12, 14, 16, 18];

function segments(s: SessionWindow): [number, number][] {
  if (!HHMM.test(s.start) || !HHMM.test(s.end)) return [];
  const a = fromOpen(toMin(s.start));
  let b = fromOpen(toMin(s.end));
  if (b === 0) b = 1440;
  return b > a ? [[a, b]] : [
    [a, 1440],
    [0, b],
  ];
}

/** 24h strip of the futures day (18:00 → 18:00 ET) with each session as a band. Killzones are filled. */
export function SessionsTimeline({ sessions, nowEt }: { sessions: SessionWindow[]; nowEt?: number }) {
  const pct = (m: number) => `${(m / 1440) * 100}%`;
  return (
    <div className="select-none" aria-hidden>
      <div className="relative h-[88px]">
        {sessions.map((s, row) =>
          segments(s).map(([a, b], i) => (
            <div
              key={`${s.name}-${i}`}
              className={cn(
                'absolute flex items-center overflow-hidden rounded-[3px] border px-1.5',
                s.killzone ? 'border-line-strong bg-band text-text' : 'border-dashed border-line text-muted',
              )}
              style={{ left: pct(a), width: pct(b - a), top: (row % 3) * 26 + 4, height: 22 }}
              title={`${s.label} ${s.start}–${s.end} ET${s.killzone ? ' · killzone' : ''}`}
            >
              <span className="truncate text-11 font-medium">{s.label}</span>
            </div>
          )),
        )}
        {nowEt !== undefined ? (
          <div className="absolute inset-y-0 w-px bg-text" style={{ left: pct(fromOpen(nowEt)) }}>
            <span className="num absolute -top-0.5 left-1 text-[10px] leading-none text-text">now</span>
          </div>
        ) : null}
      </div>
      <div className="relative h-4 border-t border-line">
        {TICKS.map((h, i) => (
          <span
            key={i}
            className={cn('num absolute top-1 text-[10px] leading-none text-faint', i === 0 ? '' : i === TICKS.length - 1 ? '-translate-x-full' : '-translate-x-1/2', i % 2 === 1 && 'max-sm:hidden')}
            style={{ left: pct(i * 120) }}
          >
            {String(h).padStart(2, '0')}
          </span>
        ))}
      </div>
    </div>
  );
}

export function SessionsTable({ sessions, onChange }: { sessions: SessionWindow[]; onChange: (s: SessionWindow[]) => void }) {
  const set = (i: number, p: Partial<SessionWindow>) => onChange(sessions.map((s, j) => (j === i ? { ...s, ...p } : s)));
  return (
    <table className="w-full max-w-[600px] text-12">
      <thead>
        <tr className="hairline-b">
          <th className="label-caps py-1.5 pl-3 text-left font-normal">Session</th>
          <th className="label-caps py-1.5 text-right font-normal">Start ET</th>
          <th className="label-caps py-1.5 text-right font-normal">End ET</th>
          <th className="label-caps py-1.5 pr-3 text-right font-normal">Killzone</th>
        </tr>
      </thead>
      <tbody>
        {sessions.map((s, i) => (
          <tr key={s.name} className="hairline-b last:shadow-none">
            <td className="py-1 pl-3 font-medium">{s.label}</td>
            {(['start', 'end'] as const).map((k) => (
              <td key={k} className="py-1 pl-2">
                <Input
                  size="sm"
                  numeric
                  aria-label={`${s.label} ${k}`}
                  className="ml-auto w-[68px]"
                  value={s[k]}
                  invalid={!HHMM.test(s[k])}
                  maxLength={5}
                  onChange={(e) => set(i, { [k]: e.target.value })}
                />
              </td>
            ))}
            <td className="py-1 pr-3 text-right">
              <Switch checked={s.killzone} onChange={(killzone) => set(i, { killzone })} label={<span className="sr-only">{s.label} is a killzone</span>} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export const sessionsValid = (s: SessionWindow[]) => s.every((x) => HHMM.test(x.start) && HHMM.test(x.end));
