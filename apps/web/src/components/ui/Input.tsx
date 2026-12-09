'use client';
import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';
import { cn } from './cn';
import { Icon, type IconName } from './icons';

export const fieldBase =
  'w-full rounded-ctl border border-line bg-bg text-text placeholder:text-faint ' +
  'transition-[border-color,box-shadow] duration-[var(--dur)] ease-out ' +
  'hover:border-line-strong focus-visible:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent-soft ' +
  'disabled:cursor-not-allowed disabled:opacity-50 aria-[invalid=true]:border-bear';

export interface InputProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'size'> {
  size?: 'sm' | 'md';
  /** Leading icon inside the field. */
  icon?: IconName;
  /** Static suffix inside the field, e.g. "pts", "$". */
  suffix?: ReactNode;
  /** Render value in mono, right-aligned (prices, qty). Defaults to true for type="number". */
  numeric?: boolean;
  invalid?: boolean;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { size = 'md', icon, suffix, numeric, invalid, className, type = 'text', ...rest },
  ref,
) {
  const isNum = numeric ?? type === 'number';
  return (
    <div className={cn('relative flex items-center', className)}>
      {icon ? <Icon name={icon} size={14} className="pointer-events-none absolute left-2 text-faint" /> : null}
      <input
        ref={ref}
        type={type}
        inputMode={isNum && type === 'number' ? 'decimal' : rest.inputMode}
        aria-invalid={invalid || undefined}
        className={cn(
          fieldBase,
          size === 'sm' ? 'h-6 px-2 text-12' : 'h-7 px-2 text-13',
          icon && 'pl-7',
          suffix ? 'pr-9' : null,
          isNum && 'num text-right',
        )}
        {...rest}
      />
      {suffix ? <span className="pointer-events-none absolute right-2 text-12 text-faint">{suffix}</span> : null}
    </div>
  );
});

export interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea(
  { invalid, className, rows = 4, ...rest },
  ref,
) {
  return (
    <textarea
      ref={ref}
      rows={rows}
      aria-invalid={invalid || undefined}
      className={cn(fieldBase, 'min-h-16 resize-y px-2 py-1.5 text-13 leading-[1.5]', className)}
      {...rest}
    />
  );
});

export interface SelectOption<V extends string = string> {
  value: V;
  label: string;
  disabled?: boolean;
}

export interface SelectProps<V extends string = string>
  extends Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size' | 'onChange' | 'value'> {
  options: readonly SelectOption<V>[];
  value?: V;
  onChange?: (value: V) => void;
  size?: 'sm' | 'md';
  invalid?: boolean;
  placeholder?: string;
}

/** Native select (best on mobile, fully accessible), styled with tokens. */
export function Select<V extends string = string>({
  options,
  value,
  onChange,
  size = 'md',
  invalid,
  placeholder,
  className,
  ...rest
}: SelectProps<V>) {
  return (
    <div className={cn('relative flex items-center', className)}>
      <select
        value={value ?? ''}
        onChange={(e) => onChange?.(e.target.value as V)}
        aria-invalid={invalid || undefined}
        className={cn(fieldBase, 'appearance-none pr-7', size === 'sm' ? 'h-6 pl-2 text-12' : 'h-7 pl-2 text-13')}
        {...rest}
      >
        {placeholder !== undefined ? (
          <option value="" disabled>
            {placeholder}
          </option>
        ) : null}
        {options.map((o) => (
          <option key={o.value} value={o.value} disabled={o.disabled}>
            {o.label}
          </option>
        ))}
      </select>
      <Icon name="chevron-down" size={14} className="pointer-events-none absolute right-2 text-faint" />
    </div>
  );
}

export interface FieldProps {
  label: ReactNode;
  /** Help text under the control. */
  hint?: ReactNode;
  error?: ReactNode;
  /** Render label on the left (settings rows) instead of above. */
  inline?: boolean;
  className?: string;
  /** Receives the generated id; pass it to the control's id. */
  children: (id: string) => ReactNode;
}

/** Label + control + hint/error, wired for a11y. */
export function Field({ label, hint, error, inline, className, children }: FieldProps) {
  const id = useId();
  return (
    <div className={cn(inline ? 'flex items-center justify-between gap-4' : 'flex flex-col gap-1', className)}>
      <label htmlFor={id} className={cn('text-12 font-medium text-muted', inline && 'shrink-0')}>
        {label}
      </label>
      <div className={cn(inline && 'min-w-0 flex-1 max-w-64')}>{children(id)}</div>
      {error ? (
        <p className="text-12 text-bear" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="text-12 text-faint">{hint}</p>
      ) : null}
    </div>
  );
}

export interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: ReactNode;
  disabled?: boolean;
  id?: string;
  className?: string;
}

export function Switch({ checked, onChange, label, disabled, id, className }: SwitchProps) {
  const auto = useId();
  const sid = id ?? auto;
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <button
        id={sid}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative h-4 w-7 shrink-0 rounded-full border transition-colors duration-[var(--dur)] ease-out disabled:opacity-45',
          checked ? 'border-accent bg-accent' : 'border-line-strong bg-raised',
        )}
      >
        <span
          className={cn(
            'absolute left-0 top-[1px] h-3 w-3 rounded-full transition-transform duration-[var(--dur)] ease-out',
            checked ? 'translate-x-[13px] bg-on-accent' : 'translate-x-[1px] bg-muted',
          )}
        />
      </button>
      {label ? (
        <label htmlFor={sid} className="cursor-pointer text-13">
          {label}
        </label>
      ) : null}
    </span>
  );
}

export interface CheckboxProps extends Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> {
  label?: ReactNode;
  onChange?: (checked: boolean) => void;
}

export function Checkbox({ label, onChange, className, checked, ...rest }: CheckboxProps) {
  return (
    <label className={cn('inline-flex cursor-pointer items-center gap-2 text-13', className)}>
      <span className="relative inline-flex h-3.5 w-3.5 shrink-0">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange?.(e.target.checked)}
          className="peer h-3.5 w-3.5 cursor-pointer appearance-none rounded-[3px] border border-line-strong bg-bg checked:border-accent checked:bg-accent"
          {...rest}
        />
        <Icon
          name="check"
          size={12}
          className="pointer-events-none absolute left-px top-px hidden text-on-accent peer-checked:block"
          strokeWidth={2}
        />
      </span>
      {label}
    </label>
  );
}
