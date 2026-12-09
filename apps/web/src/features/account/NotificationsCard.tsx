'use client';
import { useCallback, useEffect, useState } from 'react';
import type { AlertKind, NotificationSettings } from '@kz/core';
import { SettingRow } from './PreferencesCard';
import { disablePush, enablePush, pushStatus, sendTestPush } from '@/lib/api';
import { Badge, Button, Chip, Input, Panel, Skeleton, Switch, toast, type Tone } from '@/components/ui';

const KINDS: { kind: AlertKind; label: string; hint: string }[] = [
  { kind: 'sweep', label: 'Sweep', hint: 'A level was swept' },
  { kind: 'shift', label: 'MSS', hint: 'Structure shifted after a sweep' },
  { kind: 'armed', label: 'Armed', hint: 'Entry zone, stop and target set' },
  { kind: 'trigger', label: 'Trigger', hint: 'Price reached the entry' },
  { kind: 'outcome', label: 'Outcome', hint: 'Target or stop hit' },
  { kind: 'invalidated', label: 'Invalidated', hint: 'Setup cancelled before entry' },
  { kind: 'level', label: 'Level', hint: 'Price near a key level' },
  { kind: 'risk', label: 'Risk', hint: 'Daily loss / drawdown warnings' },
  { kind: 'system', label: 'System', hint: 'Data feed problems' },
];

type PushState = 'unsupported' | 'denied' | 'off' | 'on';
const PUSH: Record<PushState, { label: string; tone: Tone }> = {
  on: { label: 'On', tone: 'bull' },
  off: { label: 'Off', tone: 'muted' },
  denied: { label: 'Blocked', tone: 'bear' },
  unsupported: { label: 'Unsupported', tone: 'muted' },
};

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export function NotificationsCard({ value, onChange }: { value: NotificationSettings; onChange: (n: NotificationSettings) => void }) {
  const [push, setPush] = useState<PushState | null>(null);
  const [busy, setBusy] = useState<'toggle' | 'test' | null>(null);
  const [score, setScore] = useState(value.minScore);
  const [quiet, setQuiet] = useState(value.quietHours ?? { start: '22:00', end: '06:00' });

  const refresh = useCallback(async () => {
    try {
      setPush(await pushStatus());
    } catch {
      setPush('unsupported');
    }
  }, []);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => setScore(value.minScore), [value.minScore]);

  const togglePush = async () => {
    setBusy('toggle');
    try {
      if (push === 'on') await disablePush();
      else await enablePush();
      onChange({ ...value, push: push !== 'on' });
      await refresh();
    } catch (e) {
      toast({ title: 'Couldn’t change notifications', body: e instanceof Error ? e.message : undefined, tone: 'bear' });
      await refresh();
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    setBusy('test');
    try {
      await sendTestPush();
      toast({ title: 'Test sent', body: 'It should arrive within a few seconds.' });
    } catch (e) {
      toast({ title: 'Test failed', body: e instanceof Error ? e.message : undefined, tone: 'bear' });
    } finally {
      setBusy(null);
    }
  };

  const toggleKind = (k: AlertKind, on: boolean) =>
    onChange({ ...value, kinds: on ? [...new Set([...value.kinds, k])] : value.kinds.filter((x) => x !== k) });

  const quietOn = !!value.quietHours;
  const quietValid = HHMM.test(quiet.start) && HHMM.test(quiet.end);

  return (
    <Panel title="Notifications" flush>
      <div className="flex items-center gap-2 px-3 py-2.5 hairline-b">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-13 font-medium">
            Push to this device
            {push ? <Badge tone={PUSH[push].tone}>{PUSH[push].label}</Badge> : <Skeleton className="h-3 w-10" />}
          </div>
          <p className="text-12 text-muted">
            {push === 'denied'
              ? 'Notifications are blocked for this site. Allow them in the browser’s site settings.'
              : push === 'unsupported'
                ? 'This browser can’t receive push. On Android use Chrome; on iPhone add Killzone to the home screen first.'
                : 'Alerts arrive with the app closed. Enable on each device you trade from.'}
          </p>
        </div>
        <div className="flex shrink-0 gap-1">
          {push === 'on' ? (
            <Button size="sm" variant="ghost" onClick={test} loading={busy === 'test'}>
              Test
            </Button>
          ) : null}
          <Button size="sm" onClick={togglePush} loading={busy === 'toggle'} disabled={!push || push === 'unsupported' || push === 'denied'}>
            {push === 'on' ? 'Disable' : 'Enable'}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2 px-3 py-2.5 hairline-b">
        <span className="label-caps">Notify on</span>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Alert kinds">
          {KINDS.map((k) => (
            <Chip key={k.kind} selected={value.kinds.includes(k.kind)} onChange={(on) => toggleKind(k.kind, on)} title={k.hint}>
              {k.label}
            </Chip>
          ))}
        </div>
      </div>

      <div className="flex flex-col gap-1 px-3 py-2.5 hairline-b">
        <div className="flex items-center justify-between">
          <label htmlFor="kz-min-score" className="text-12 font-medium text-muted">
            Minimum setup score
          </label>
          <span className="num text-12">{score}</span>
        </div>
        <input
          id="kz-min-score"
          type="range"
          min={0}
          max={100}
          step={5}
          value={score}
          onChange={(e) => setScore(Number(e.target.value))}
          onPointerUp={() => score !== value.minScore && onChange({ ...value, minScore: score })}
          onKeyUp={() => score !== value.minScore && onChange({ ...value, minScore: score })}
          onBlur={() => score !== value.minScore && onChange({ ...value, minScore: score })}
          className="h-4 w-full cursor-pointer accent-accent"
        />
        <p className="text-11 text-faint">Setups scoring below this stay on the desk but don’t notify. Risk and system alerts always notify.</p>
      </div>

      <div className="flex flex-col gap-2 px-3 py-2.5 hairline-b">
        <div className="flex items-center justify-between gap-2">
          <Switch
            checked={quietOn}
            onChange={(on) => onChange({ ...value, quietHours: on ? quiet : undefined })}
            label="Quiet hours"
          />
          {quietOn ? (
            <div className="flex items-center gap-1.5">
              <Input
                size="sm"
                numeric
                aria-label="Quiet from"
                className="w-16"
                value={quiet.start}
                invalid={!HHMM.test(quiet.start)}
                onChange={(e) => setQuiet((q) => ({ ...q, start: e.target.value }))}
                onBlur={() => quietValid && onChange({ ...value, quietHours: quiet })}
              />
              <span className="text-12 text-faint">to</span>
              <Input
                size="sm"
                numeric
                aria-label="Quiet until"
                className="w-16"
                value={quiet.end}
                invalid={!HHMM.test(quiet.end)}
                onChange={(e) => setQuiet((q) => ({ ...q, end: e.target.value }))}
                onBlur={() => quietValid && onChange({ ...value, quietHours: quiet })}
              />
            </div>
          ) : null}
        </div>
        <p className="text-11 text-faint">No push inside this window, in your local time. Alerts still land in the feed.</p>
      </div>

      <div className="px-3 py-2.5">
        <SettingRow label="Sound on the desk" hint="Plays when an alert arrives while the app is open." htmlFor="kz-sound">
          <Switch id="kz-sound" checked={value.sound} onChange={(sound) => onChange({ ...value, sound })} />
        </SettingRow>
      </div>
    </Panel>
  );
}
