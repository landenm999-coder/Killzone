'use client';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { Input, Switch, Tooltip, Icon } from '@/components/ui';

/** Labelled control row used in the playbook steps: label + hint left, control right. */
export function ControlRow({ label, hint, help, htmlFor, children }: { label: string; hint?: ReactNode; help?: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="flex items-center gap-1 text-12 font-medium text-muted">
          {label}
          {help ? (
            <Tooltip wide content={help}>
              <span tabIndex={0} aria-label={`About ${label}`} className="inline-flex cursor-help text-faint">
                <Icon name="info" size={12} />
              </span>
            </Tooltip>
          ) : null}
        </label>
        {hint ? <p className="text-11 text-faint">{hint}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/**
 * Number input that keeps its own text while typing and only commits valid values in [min, max].
 */
export function NumField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
  hint,
  help,
  integer,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  hint?: ReactNode;
  help?: string;
  integer?: boolean;
}) {
  const id = useId();
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const n = Number(text);
  const valid = text.trim() !== '' && Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n));
  return (
    <ControlRow label={label} hint={valid ? hint : <span className="text-bear">{integer ? 'Whole number' : 'Number'} {min}–{max}</span>} help={help} htmlFor={id}>
      <Input
        id={id}
        type="number"
        size="sm"
        className="w-24"
        min={min}
        max={max}
        step={step}
        suffix={suffix}
        value={text}
        invalid={!valid}
        onChange={(e) => {
          setText(e.target.value);
          const v = Number(e.target.value);
          if (e.target.value.trim() !== '' && Number.isFinite(v) && v >= min && v <= max && (!integer || Number.isInteger(v))) onChange(v);
        }}
        onBlur={() => setText(String(value))}
      />
    </ControlRow>
  );
}

export function ToggleField({ label, hint, help, checked, onChange }: { label: string; hint?: ReactNode; help?: string; checked: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <ControlRow label={label} hint={hint} help={help} htmlFor={id}>
      <Switch id={id} checked={checked} onChange={onChange} />
    </ControlRow>
  );
}
