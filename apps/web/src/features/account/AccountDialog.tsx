'use client';
import { useEffect, useState } from 'react';
import type { Account, AccountKind, BrokerId, RiskRules } from '@kz/core';
import { getPreset, PRESET_DISCLAIMER, RISK_PRESETS } from '@kz/broker';
import { Button, Dialog, Field, Input, Segmented, Select } from '@/components/ui';

const KINDS: { value: AccountKind; label: string }[] = [
  { value: 'paper', label: 'Paper' },
  { value: 'evaluation', label: 'Evaluation' },
  { value: 'funded', label: 'Funded' },
];

const DD_MODES: { value: RiskRules['drawdownMode']; label: string }[] = [
  { value: 'none', label: 'None' },
  { value: 'static', label: 'Static' },
  { value: 'trailing-eod', label: 'Trailing end-of-day' },
  { value: 'trailing-intraday', label: 'Trailing intraday' },
];

const BROKER_OPTS: { value: BrokerId; label: string; disabled?: boolean }[] = [
  { value: 'none', label: 'None (journal only)' },
  { value: 'projectx', label: 'ProjectX — when funded', disabled: true },
  { value: 'tradovate', label: 'Tradovate — not available', disabled: true },
];

type NumKey = 'dailyLossLimit' | 'maxDrawdown' | 'drawdownLockAt' | 'profitTarget' | 'consistencyPct' | 'maxContracts';

export function blankAccount(): Account {
  const p = getPreset('topstep-50k')!;
  return { id: '', name: p.label, kind: p.kind, broker: 'none', firm: p.firm, startBalance: p.startBalance, rules: { ...p.rules } };
}

export interface AccountDialogProps {
  open: boolean;
  initial: Account | null;
  onClose: () => void;
  onSave: (a: Account) => Promise<void>;
}

export function AccountDialog({ open, initial, onClose, onSave }: AccountDialogProps) {
  const [a, setA] = useState<Account>(initial ?? blankAccount());
  const [nums, setNums] = useState<Record<NumKey | 'startBalance', string>>(() => toStrings(initial ?? blankAccount()));
  const [saving, setSaving] = useState(false);
  const isNew = !initial?.id;

  useEffect(() => {
    if (!open) return;
    const base = initial ?? blankAccount();
    setA(base);
    setNums(toStrings(base));
  }, [open, initial]);

  const preset = getPreset(a.rules.preset);

  const applyPreset = (id: string) => {
    const p = getPreset(id);
    if (!p) return;
    const next: Account = {
      ...a,
      name: isNew || a.name === preset?.label ? p.label : a.name,
      kind: p.kind,
      firm: p.firm,
      startBalance: p.startBalance,
      rules: { ...p.rules },
    };
    setA(next);
    setNums(toStrings(next));
  };

  const errors: Partial<Record<string, string>> = {};
  const parsed: Partial<Record<NumKey | 'startBalance', number | undefined>> = {};
  for (const k of Object.keys(nums) as (NumKey | 'startBalance')[]) {
    const raw = nums[k].trim();
    if (!raw) {
      parsed[k] = undefined;
      if (k === 'startBalance') errors[k] = 'Required';
      continue;
    }
    const n = Number(raw.replace(/[,$\s]/g, ''));
    if (!Number.isFinite(n) || n < 0) errors[k] = 'Enter a positive number';
    else parsed[k] = n;
  }
  if (parsed.consistencyPct !== undefined && (parsed.consistencyPct <= 0 || parsed.consistencyPct > 100)) errors.consistencyPct = '1–100';
  if (a.rules.drawdownMode !== 'none' && !parsed.maxDrawdown) errors.maxDrawdown = 'Required for a drawdown rule';
  if (a.rules.flatBy && !/^([01]\d|2[0-3]):[0-5]\d$/.test(a.rules.flatBy)) errors.flatBy = 'HH:MM, 24h ET';
  if (!a.name.trim()) errors.name = 'Required';
  const valid = Object.keys(errors).length === 0;

  const submit = async () => {
    if (!valid) return;
    setSaving(true);
    try {
      const rules: RiskRules = {
        preset: a.rules.preset,
        drawdownMode: a.rules.drawdownMode,
        flatBy: a.rules.flatBy || undefined,
        dailyLossLimit: parsed.dailyLossLimit,
        maxDrawdown: a.rules.drawdownMode === 'none' ? undefined : parsed.maxDrawdown,
        drawdownLockAt: a.rules.drawdownMode === 'none' || a.rules.drawdownMode === 'static' ? undefined : parsed.drawdownLockAt,
        profitTarget: parsed.profitTarget,
        consistencyPct: parsed.consistencyPct,
        maxContracts: parsed.maxContracts,
      };
      await onSave({ ...a, name: a.name.trim(), startBalance: parsed.startBalance ?? 0, rules });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const num = (k: NumKey | 'startBalance', label: string, suffix: string, hint?: string, disabled?: boolean) => (
    <Field label={label} error={errors[k]} hint={hint}>
      {(id) => (
        <Input
          id={id}
          inputMode="decimal"
          numeric
          suffix={suffix}
          disabled={disabled}
          value={disabled ? '' : nums[k]}
          invalid={!!errors[k]}
          placeholder={disabled ? '—' : 'Not set'}
          onChange={(e) => setNums((s) => ({ ...s, [k]: e.target.value }))}
        />
      )}
    </Field>
  );

  const dd = a.rules.drawdownMode;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      dismissible={false}
      size="lg"
      title={isNew ? 'Add account' : `Edit ${initial?.name ?? 'account'}`}
      description="Rules drive the risk meters. Start from a preset, then match every number to your firm."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} disabled={!valid} loading={saving}>
            {isNew ? 'Add account' : 'Save'}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Preset" hint={preset && preset.id !== 'custom' && preset.id !== 'paper' ? PRESET_DISCLAIMER : undefined}>
            {(id) => (
              <Select
                id={id}
                value={a.rules.preset}
                onChange={applyPreset}
                options={RISK_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
              />
            )}
          </Field>
          <Field label="Name" error={errors.name}>
            {(id) => <Input id={id} data-autofocus value={a.name} invalid={!!errors.name} onChange={(e) => setA({ ...a, name: e.target.value })} />}
          </Field>
        </div>
        {preset?.notes.length ? (
          <ul className="flex flex-col gap-0.5 rounded-ctl border border-line px-3 py-2 text-12 text-muted">
            {preset.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Kind">
            {() => <Segmented label="Account kind" size="sm" block options={KINDS} value={a.kind} onChange={(kind) => setA({ ...a, kind })} />}
          </Field>
          {num('startBalance', 'Start balance', '$')}
          <Field label="Broker" hint="Connect once funded. See Broker below.">
            {(id) => <Select id={id} value={a.broker === 'paper' ? 'none' : a.broker} onChange={(broker) => setA({ ...a, broker })} options={BROKER_OPTS} />}
          </Field>
        </div>

        <fieldset className="flex flex-col gap-3">
          <legend className="label-caps mb-2">Loss limits</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {num('dailyLossLimit', 'Daily loss limit', '$', 'Blank = none')}
            <Field label="Drawdown">
              {(id) => (
                <Select
                  id={id}
                  value={dd}
                  options={DD_MODES}
                  onChange={(drawdownMode) => setA({ ...a, rules: { ...a.rules, drawdownMode } })}
                />
              )}
            </Field>
            {num('maxDrawdown', 'Max drawdown', '$', undefined, dd === 'none')}
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {num(
              'drawdownLockAt',
              'Stops trailing at +',
              '$',
              dd === 'trailing-eod' || dd === 'trailing-intraday'
                ? parsed.drawdownLockAt !== undefined && parsed.maxDrawdown !== undefined && parsed.startBalance !== undefined
                  ? `Floor locks at $${(parsed.startBalance + parsed.drawdownLockAt - parsed.maxDrawdown).toLocaleString('en-US')}`
                  : 'Profit above start where the floor stops'
                : 'Trailing modes only',
              dd === 'none' || dd === 'static',
            )}
            {num('maxContracts', 'Max contracts', 'ct', 'Minis. 10 micros = 1 mini')}
            <Field label="Flat by (ET)" error={errors.flatBy} hint="Blank = none">
              {(id) => (
                <Input
                  id={id}
                  numeric
                  placeholder="16:10"
                  value={a.rules.flatBy ?? ''}
                  invalid={!!errors.flatBy}
                  onChange={(e) => setA({ ...a, rules: { ...a.rules, flatBy: e.target.value } })}
                />
              )}
            </Field>
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-3">
          <legend className="label-caps mb-2">Pass / payout</legend>
          <div className="grid gap-3 sm:grid-cols-3">
            {num('profitTarget', 'Profit target', '$', 'Blank = none')}
            {num('consistencyPct', 'Best day ≤', '%', 'Of total profit. Blank = none')}
          </div>
        </fieldset>
      </div>
    </Dialog>
  );
}

function toStrings(a: Account): Record<NumKey | 'startBalance', string> {
  const s = (n: number | undefined) => (n === undefined ? '' : String(n));
  return {
    startBalance: s(a.startBalance),
    dailyLossLimit: s(a.rules.dailyLossLimit),
    maxDrawdown: s(a.rules.maxDrawdown),
    drawdownLockAt: s(a.rules.drawdownLockAt),
    profitTarget: s(a.rules.profitTarget),
    consistencyPct: s(a.rules.consistencyPct),
    maxContracts: s(a.rules.maxContracts),
  };
}
