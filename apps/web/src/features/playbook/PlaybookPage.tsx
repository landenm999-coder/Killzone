'use client';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import type { EngineConfig, LevelKind, Timeframe, UiExtras } from '@kz/core';
import { tradingDate, zonedParts } from '@kz/broker';
import { defaultEngineConfig } from '@/lib/engine-bridge';
import { useNow } from '@/hooks/useNow';
import { PageHeader } from '@/components/shell';
import { useSettings } from '@/features/account';
import { Badge, Button, Checkbox, Chip, ErrorState, Panel, Segmented, Skeleton, cn, fmtRR, toast } from '@/components/ui';
import { NumField, ToggleField } from './controls';
import { DEFAULT_PLAYBOOK_RULES, LEVELS } from './model';
import { RulesChecklist } from './RulesChecklist';
import { SessionsTable, SessionsTimeline, sessionsValid } from './SessionsTimeline';

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function PlaybookPage() {
  const { settings, error, reload, patch } = useSettings();
  const now = useNow(60_000);
  const [draft, setDraft] = useState<EngineConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const defaults = useMemo(() => defaultEngineConfig(), []);

  useEffect(() => {
    if (settings && !draft) setDraft(settings.engine);
  }, [settings, draft]);

  const dirty = !!(settings && draft && !same(settings.engine, draft));
  const isDefault = !!(draft && same(draft, defaults));
  const valid = !!draft && sessionsValid(draft.sessions) && draft.entryTimeframes.length > 0 && draft.sweepableLevels.length > 0;

  // Warn before leaving with unsaved engine changes.
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [dirty]);

  const set = <K extends keyof EngineConfig>(k: K, v: EngineConfig[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  const save = async () => {
    if (!draft || !valid) return;
    setSaving(true);
    try {
      const saved = await patch({ engine: draft });
      setDraft(saved.engine);
      toast({ title: 'Playbook saved', body: 'Detection re-runs with these settings on the next bar and the next scan.' });
    } catch {
      /* toast shown by patch */
    } finally {
      setSaving(false);
    }
  };

  const rules = (settings?.ui as (UiExtras & Record<string, unknown>) | undefined)?.playbookRules ?? DEFAULT_PLAYBOOK_RULES;
  const saveRules = (playbookRules: string[]) => patch({ ui: { ...settings!.ui, playbookRules } as typeof settings extends null ? never : NonNullable<typeof settings>['ui'] });

  const et = now ? zonedParts(now) : null;
  const day = now ? tradingDate(now) : '';

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        title="Playbook"
        meta={dirty ? <span className="text-warn">Unsaved changes</span> : isDefault ? 'Default model' : 'Customised'}
        actions={
          <>
            {dirty ? (
              <Button size="sm" variant="ghost" onClick={() => settings && setDraft(settings.engine)}>
                Discard
              </Button>
            ) : null}
            <Button size="sm" icon="refresh" disabled={!draft || isDefault} onClick={() => setDraft(defaultEngineConfig())}>
              <span className="max-sm:hidden">Reset to defaults</span>
              <span className="sm:hidden">Defaults</span>
            </Button>
            <Button size="sm" variant="primary" disabled={!dirty || !valid} loading={saving} onClick={save}>
              Save
            </Button>
          </>
        }
      />
      {error ? (
        <ErrorState title="Couldn’t load the playbook" error={error} onRetry={() => void reload()} />
      ) : !draft || !settings ? (
        <div className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_360px]" aria-busy>
          <div className="flex flex-col gap-4 p-4 lg:border-r lg:border-line">
            <Skeleton lines={10} />
          </div>
          <div className="p-4">
            <Skeleton lines={8} />
          </div>
        </div>
      ) : (
        <div className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="flex min-w-0 flex-col lg:border-r lg:border-line">
            <p className="px-3 py-2 text-12 text-muted hairline-b sm:px-4">
              TJR’s model as Killzone runs it. Each step is a stage of a setup; the controls beside it are the engine’s settings for that step.
              Saving re-runs detection on the next bar. Alerts already sent stay as they were.
            </p>
            <Panel title="The model" flush>
              <ol className="@container flex flex-col">
                <Step
                  n={1}
                  title="Bias and draw on liquidity"
                  body="Read 1h/4h structure and find the nearest untaken PDH/PDL/PWH/PWL. Longs when the draw is above, shorts when below."
                  engine={draft.requireBias ? 'Setups against the HTF bias never arm.' : 'Bias adds to the score; counter-bias setups still arm.'}
                >
                  <ToggleField label="Require HTF bias" hint="Only arm setups in the bias direction" checked={draft.requireBias} onChange={(v) => set('requireBias', v)} />
                </Step>
                <Step
                  n={2}
                  title="Liquidity sweep"
                  body="Price runs a marked level by at least one tick and closes back on the original side (that bar or the next). The wick extreme is the stop reference."
                  engine={`${draft.sweepableLevels.length} level kinds can start a setup${draft.killzoneOnly ? ', only inside a killzone' : ''}.`}
                >
                  <ToggleField label="Killzone only" hint="Ignore sweeps outside killzones" checked={draft.killzoneOnly} onChange={(v) => set('killzoneOnly', v)} />
                  <NumField label="Equal-level tolerance" hint="EQH/EQL: swings this close" value={draft.eqToleranceTicks} min={0} max={40} integer suffix="tk" onChange={(v) => set('eqToleranceTicks', v)} />
                  <p className="py-1.5 text-11 text-faint">
                    Which levels count: <a href="#levels" className="text-accent hover:underline">Liquidity levels</a> below.
                  </p>
                </Step>
                <Step
                  n={3}
                  title="Market structure shift with displacement"
                  body="After the sweep, a candle closes through the most recent opposing swing with a large body. The first break against the sweep is the MSS; later ones are BOS."
                  engine={`MSS within ${draft.maxBarsToShift} bars, body ≥ ${draft.dispBodyAtr}× ATR(14)${draft.requireSmt ? ', SMT required' : ''}.`}
                >
                  <SwingLens value={draft.swingLen} onChange={(v) => set('swingLen', v)} />
                  <NumField label="Displacement" hint="Body vs ATR(14)" help="A candle (or 2–3 candle run) whose body is at least this multiple of ATR(14) and at least 60% of its range." value={draft.dispBodyAtr} min={0.3} max={5} step={0.1} suffix="×" onChange={(v) => set('dispBodyAtr', v)} />
                  <NumField label="Max bars to shift" hint="From sweep to MSS" value={draft.maxBarsToShift} min={1} max={200} integer onChange={(v) => set('maxBarsToShift', v)} />
                  <ToggleField label="Require SMT" hint="NQ/ES divergence at the sweep" help="One of NQ/ES makes the new high (low) while the other fails to. Bearish SMT at a buy-side sweep, bullish at a sell-side sweep." checked={draft.requireSmt} onChange={(v) => set('requireSmt', v)} />
                </Step>
                <Step
                  n={4}
                  title="Entry on the retrace"
                  body="Enter when price returns into the FVG left by the displacement leg. Without one, use an inverted FVG, then a retest of the broken structure."
                  engine={`Entry at the zone ${draft.entryMode === 'ce' ? 'CE (50%)' : 'edge'} on ${draft.entryTimeframes.join(' / ') || '—'}. Expires after ${draft.maxBarsToTrigger} bars${draft.expireAtKillzoneEnd ? ' or at the killzone end' : ''}.`}
                >
                  <div className="flex items-center justify-between gap-3 py-1.5">
                    <span className="text-12 font-medium text-muted">Entry price</span>
                    <Segmented
                      label="Entry mode"
                      size="sm"
                      value={draft.entryMode}
                      onChange={(v) => set('entryMode', v)}
                      options={[
                        { value: 'edge', label: 'Zone edge' },
                        { value: 'ce', label: 'CE 50%' },
                      ]}
                    />
                  </div>
                  <div className="flex items-center justify-between gap-3 py-1.5">
                    <span className="text-12 font-medium text-muted">Entry timeframes</span>
                    <div className="flex gap-1" role="group" aria-label="Entry timeframes">
                      {(['1m', '5m', '15m'] as Timeframe[]).map((tf) => (
                        <Chip
                          key={tf}
                          className="num"
                          selected={draft.entryTimeframes.includes(tf)}
                          onChange={(on) => set('entryTimeframes', on ? [...draft.entryTimeframes, tf].sort() : draft.entryTimeframes.filter((x) => x !== tf))}
                        >
                          {tf}
                        </Chip>
                      ))}
                    </div>
                  </div>
                  {!draft.entryTimeframes.length ? <p className="text-11 text-bear">Pick at least one timeframe.</p> : null}
                  <NumField label="Min FVG size" value={draft.minFvgTicks} min={1} max={80} integer suffix="tk" onChange={(v) => set('minFvgTicks', v)} />
                  <NumField label="Max bars to trigger" hint="Armed → entry" value={draft.maxBarsToTrigger} min={1} max={500} integer onChange={(v) => set('maxBarsToTrigger', v)} />
                  <ToggleField label="Expire at killzone end" checked={draft.expireAtKillzoneEnd} onChange={(v) => set('expireAtKillzoneEnd', v)} />
                </Step>
                <Step
                  n={5}
                  title="Stop beyond the sweep"
                  body="The stop sits past the sweep’s wick extreme. If price closes beyond it before the entry fills, the setup is invalidated."
                  engine={`Stop = sweep extreme + ${draft.stopPadTicks} ticks (${(draft.stopPadTicks * 0.25).toFixed(2)} pts).`}
                >
                  <NumField label="Stop padding" value={draft.stopPadTicks} min={0} max={40} integer suffix="tk" onChange={(v) => set('stopPadTicks', v)} />
                </Step>
                <Step
                  n={6}
                  title="Target the opposing liquidity"
                  body="Target 1 is the nearest opposing internal liquidity; target 2 the opposing session or day level. Skip anything that doesn’t pay enough."
                  engine={`Rejects setups under ${fmtRR(draft.minRR)} to target 1.`}
                >
                  <NumField label="Minimum R:R" hint="To target 1" value={draft.minRR} min={0.5} max={10} step={0.1} suffix="R" onChange={(v) => set('minRR', v)} />
                </Step>
              </ol>
            </Panel>

            <div className="border-t border-line">
              <Panel title="Sessions and killzones" meta="ET · futures day 18:00 → 18:00" flush>
                <div className="px-3 pb-2 pt-3 sm:px-4">
                  <SessionsTimeline sessions={draft.sessions} nowEt={et ? et.hh * 60 + et.mm : undefined} />
                </div>
                <div className="overflow-x-auto hairline-t">
                  <SessionsTable sessions={draft.sessions} onChange={(s) => set('sessions', s)} />
                </div>
                {!sessionsValid(draft.sessions) ? <p className="px-3 pb-2 text-11 text-bear">Times are 24h HH:MM in ET.</p> : null}
                <p className="px-3 py-2 text-11 text-faint hairline-t">
                  Filled bands are killzones: setups there score higher{draft.killzoneOnly ? ' and are the only ones allowed' : ''}. Dashed bands are tracked for levels only.
                </p>
              </Panel>
            </div>

            <div className="border-t border-line" id="levels">
              <LevelsTable
                selected={draft.sweepableLevels}
                onChange={(v) => set('sweepableLevels', v)}
              />
            </div>
          </div>

          <div className="flex min-w-0 flex-col max-lg:border-t max-lg:border-line">
            <RulesChecklist rules={rules} day={day} onSave={saveRules} />
          </div>
        </div>
      )}
    </div>
  );
}

function Step({ n, title, body, engine, children }: { n: number; title: string; body: string; engine: string; children: ReactNode }) {
  return (
    <li className="grid gap-x-6 gap-y-2 px-3 py-3 hairline-b last:shadow-none sm:px-4 @3xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="flex min-w-0 gap-3">
        <span aria-hidden className="num flex h-5 w-5 shrink-0 items-center justify-center rounded-[3px] border border-line text-11 text-muted">
          {n}
        </span>
        <div className="min-w-0">
          <h3 className="text-13 font-semibold">{title}</h3>
          <p className="mt-0.5 text-12 leading-[1.5] text-muted">{body}</p>
          <p className="num mt-1.5 text-11 text-faint">{engine}</p>
        </div>
      </div>
      <div className="flex flex-col divide-y divide-line max-@3xl:ml-8">{children}</div>
    </li>
  );
}

function SwingLens({ value, onChange }: { value: EngineConfig['swingLen']; onChange: (v: EngineConfig['swingLen']) => void }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-12 font-medium text-muted">
        Swing length
        <span className="block text-11 font-normal text-faint">Bars each side of a pivot</span>
      </span>
      <div className="flex gap-1">
        {(['1m', '5m', '15m'] as Timeframe[]).map((tf) => (
          <label key={tf} className="flex items-center gap-1">
            <span className="num text-11 text-faint">{tf}</span>
            <input
              type="number"
              min={1}
              max={10}
              aria-label={`Swing length ${tf}`}
              value={value[tf] ?? 2}
              onChange={(e) => {
                const v = Math.round(Number(e.target.value));
                if (v >= 1 && v <= 10) onChange({ ...value, [tf]: v });
              }}
              className="num h-6 w-9 rounded-ctl border border-line bg-bg px-1 text-right text-12 hover:border-line-strong focus-visible:border-accent focus-visible:outline-none"
            />
          </label>
        ))}
      </div>
    </div>
  );
}

const SIDE: Record<string, string> = { buy: 'Buy-side', sell: 'Sell-side', none: 'Reference' };

function LevelsTable({ selected, onChange }: { selected: LevelKind[]; onChange: (v: LevelKind[]) => void }) {
  const groups = ['Day & week', 'Sessions', 'Structure', 'Reference'] as const;
  const sweepable = LEVELS.filter((l) => l.side !== 'none');
  const allOn = sweepable.every((l) => selected.includes(l.kind));
  return (
    <Panel
      title="Liquidity levels"
      meta={`${selected.length} of ${sweepable.length} can start a setup`}
      flush
      actions={
        <Button size="sm" variant="ghost" onClick={() => onChange(allOn ? [] : sweepable.map((l) => l.kind))}>
          {allOn ? 'None' : 'All'}
        </Button>
      }
    >
      <div className="overflow-x-auto">
        <table className="w-full text-12">
          <thead>
            <tr className="hairline-b">
              <th className="label-caps w-10 py-1.5 pl-3 text-left font-normal sm:pl-4">
                <span className="sr-only">Sweepable</span>
              </th>
              <th className="label-caps py-1.5 text-left font-normal">Level</th>
              <th className="label-caps py-1.5 text-left font-normal max-sm:hidden">Side</th>
              <th className="label-caps py-1.5 pr-3 text-left font-normal max-md:hidden">What it is</th>
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g}>
              <tr>
                <th colSpan={4} className="label-caps bg-raised/40 py-1 pl-3 text-left font-normal sm:pl-4">
                  {g}
                </th>
              </tr>
              {LEVELS.filter((l) => l.group === g).map((l) => {
                const ref = l.side === 'none';
                const on = selected.includes(l.kind);
                return (
                  <tr key={l.kind} className={cn('hairline-b', !ref && !on && 'text-muted')}>
                    <td className="py-1.5 pl-3 sm:pl-4">
                      {ref ? null : (
                        <Checkbox
                          aria-label={`${l.name} can start a setup`}
                          checked={on}
                          onChange={(v) => onChange(v ? [...selected, l.kind] : selected.filter((k) => k !== l.kind))}
                        />
                      )}
                    </td>
                    <td className="py-1.5 pr-2">
                      <span className="flex items-center gap-2">
                        <Badge mono tone={ref ? 'muted' : 'neutral'} className="w-[92px] justify-center">
                          {l.kind.replace('_', ' ')}
                        </Badge>
                        <span className="truncate">{l.name}</span>
                      </span>
                    </td>
                    <td className="py-1.5 pr-2 text-muted max-sm:hidden">{SIDE[l.side]}</td>
                    <td className="py-1.5 pr-3 text-muted max-md:hidden">{l.what}</td>
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
      </div>
      {!selected.length ? <p className="px-3 py-2 text-11 text-bear">Pick at least one level, or no setups can form.</p> : null}
    </Panel>
  );
}
