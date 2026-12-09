'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Trade } from '@kz/core';
import { Badge, Button, Chip, Dialog, Field, Input, Kbd, Segmented, Select, Textarea, cn, toast } from '@/components/ui';
import { calc } from '../lib/calc';
import { COMMON_SYMBOLS, MISTAKES, SETUP_SUGGESTIONS } from '../lib/constants';
import { dur, fmtPoints, fmtR, money, num, signedPoints, tone } from '../lib/format';
import { cleanSym, normalizeSymbol, pointValueFor, symbolRoot } from '../lib/instruments';
import { deleteTrade, getTrades, newTradeId, saveTrade, useJournalContext } from '../store';
import { RatingInput } from './RatingInput';
import { ScreenshotField, imageFiles, uploadImages } from './Screenshots';

export interface TradeFormDialogProps {
  open: boolean;
  /** Called with false when the dialog closes (saved, cancelled, Escape). */
  onOpenChange?: (open: boolean) => void;
  /** Alias for onOpenChange(false), per docs/DESIGN.md. */
  onClose?: () => void;
  /** Existing trade (has an id that's stored) → edit; otherwise prefill for a new trade (e.g. from a setup). */
  initial?: Partial<Trade>;
  /** Called after a successful save. */
  onSaved?: (t: Trade) => void;
}

interface FormState {
  date: string;
  symbol: string;
  side: 'Long' | 'Short';
  qty: string;
  entry: string;
  exit: string;
  stop: string;
  fees: string;
  mult: string;
  time: string;
  exitTime: string;
  setupTag: string;
  accountId: string;
  mistakes: string[];
  rating: number;
  notes: string;
  imgs: string[];
}

const s = (v: unknown) => (v == null || (typeof v === 'number' && !Number.isFinite(v)) ? '' : String(v));

function toForm(t: Partial<Trade>, today: string, defaults: Partial<Trade>): FormState {
  return {
    date: t.date || today,
    symbol: t.symbol ?? defaults.symbol ?? '',
    side: t.side ?? 'Long',
    qty: s(t.qty ?? defaults.qty),
    entry: s(t.entry),
    exit: s(t.exit),
    stop: t.stop ? s(t.stop) : '',
    fees: t.fees ? s(t.fees) : '',
    mult: t.mult && t.mult !== 1 ? s(t.mult) : t.symbol ? s(pointValueFor(t.symbol) ?? '') : s(defaults.mult ?? ''),
    time: t.time ?? '',
    exitTime: t.exitTime ?? '',
    setupTag: t.setupTag ?? '',
    accountId: t.accountId ?? defaults.accountId ?? '',
    mistakes: [...(t.mistakes ?? [])],
    rating: t.rating ?? 0,
    notes: t.notes ?? '',
    imgs: [...(t.imgs ?? [])],
  };
}

/**
 * Log / edit trade. Exported from '@/features/trades' and used by the shell's global "+ Log trade",
 * by setup detail ("Log trade from this setup") and by /trades and /journal.
 */
export function TradeFormDialog({ open, onOpenChange, onClose, initial, onSaved }: TradeFormDialogProps) {
  const ctx = useJournalContext();
  const close = useCallback(() => {
    onOpenChange?.(false);
    onClose?.();
  }, [onOpenChange, onClose]);

  const existing = initial?.id ? getTrades().find((t) => t.id === initial.id) : undefined;
  const editing = !!existing;
  const base = useMemo(() => ({ ...(existing ?? {}), ...(initial ?? {}) }), [existing, initial]);

  // New trades default to the last trade's symbol / size / account so repeat entries are quick.
  const defaults = useMemo<Partial<Trade>>(() => {
    const last = [...getTrades()].sort((a, b) => (a.date + (a.time ?? '')).localeCompare(b.date + (b.time ?? ''))).at(-1);
    return { symbol: last?.symbol ?? 'MNQ', qty: last?.qty ?? 1, mult: last?.mult, accountId: last?.accountId ?? ctx.account?.id };
  }, [ctx.account?.id, open]); // eslint-disable-line react-hooks/exhaustive-deps

  const [f, setF] = useState<FormState>(() => toForm(base, ctx.today, defaults));
  const [multTouched, setMultTouched] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<keyof FormState | 'form', string>>>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);

  // Reset whenever the dialog opens with a new subject.
  const openKey = open ? `${initial?.id ?? 'new'}|${initial?.setupId ?? ''}|${initial?.date ?? ''}` : '';
  useEffect(() => {
    if (!open) return;
    setF(toForm(base, ctx.today, editing ? {} : defaults));
    setMultTouched(editing && !!existing?.mult);
    setErrors({});
    setSaving(false);
  }, [openKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => {
    setF((p) => ({ ...p, [k]: v }));
    if (errors[k]) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  const onSymbol = (v: string) => {
    const next = { ...f, symbol: v };
    const pv = pointValueFor(v);
    if (!multTouched) next.mult = pv ? String(pv) : '';
    setF(next);
    if (errors.symbol) setErrors((e) => ({ ...e, symbol: undefined }));
  };

  const parsed = useMemo(() => {
    const qty = num(f.qty), entry = num(f.entry), exit = num(f.exit);
    const ok = ![qty, entry, exit].some(isNaN);
    const t = { qty, entry, exit, side: f.side, stop: num(f.stop) || 0, fees: num(f.fees) || 0, mult: num(f.mult) || 1, time: f.time, exitTime: f.exitTime };
    return { ok, t, c: ok ? calc(t) : null };
  }, [f]);

  const stopWrongSide = useMemo(() => {
    const e = num(f.entry), st = num(f.stop);
    if (isNaN(e) || isNaN(st) || !st) return false;
    return f.side === 'Long' ? st >= e : st <= e;
  }, [f.entry, f.stop, f.side]);

  const accountOptions = useMemo(() => [{ value: '', label: 'No account' }, ...ctx.accounts.map((a) => ({ value: a.id, label: a.name }))], [ctx.accounts]);
  const setupOptions = useMemo(() => [...new Set([...SETUP_SUGGESTIONS, ...getTrades().map((t) => t.setupTag).filter(Boolean) as string[]])], [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const symbolOptions = useMemo(() => [...new Set([...COMMON_SYMBOLS, ...getTrades().map((t) => t.symbol)])].slice(0, 20), [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function addFiles(files: File[]) {
    if (!files.length) return;
    setUploading(true);
    const paths = await uploadImages(files);
    setUploading(false);
    if (paths.length) setF((p) => ({ ...p, imgs: [...p.imgs, ...paths] }));
  }

  function validate(): Partial<Record<keyof FormState | 'form', string>> {
    const e: Partial<Record<keyof FormState | 'form', string>> = {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(f.date)) e.date = 'Required';
    if (!normalizeSymbol(f.symbol)) e.symbol = 'Required';
    const q = num(f.qty);
    if (isNaN(q) || q <= 0) e.qty = 'Above 0';
    if (isNaN(num(f.entry))) e.entry = 'Required';
    if (isNaN(num(f.exit))) e.exit = 'Required';
    if (f.stop && isNaN(num(f.stop))) e.stop = 'Not a number';
    if (f.fees && isNaN(num(f.fees))) e.fees = 'Not a number';
    if (f.mult && !(num(f.mult) > 0)) e.mult = 'Above 0';
    return e;
  }

  async function submit(ev?: FormEvent) {
    ev?.preventDefault();
    if (saving) return;
    const e = validate();
    if (Object.keys(e).length) {
      setErrors({ ...e, form: 'Date, symbol, quantity, entry and exit are required.' });
      const first = formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
      first?.focus();
      return;
    }
    const sym = cleanSym(f.symbol).sym;
    const rec: Trade = {
      ...(existing ?? {}),
      id: existing?.id ?? initial?.id ?? newTradeId(),
      date: f.date,
      time: f.time || undefined,
      exitTime: f.exitTime || undefined,
      symbol: sym,
      side: f.side,
      qty: num(f.qty),
      entry: num(f.entry),
      exit: num(f.exit),
      stop: num(f.stop) || undefined,
      fees: num(f.fees) || undefined,
      mult: num(f.mult) || 1,
      setupId: base.setupId,
      setupTag: f.setupTag.trim() || undefined,
      accountId: f.accountId || undefined,
      mistakes: f.mistakes,
      rating: f.rating || undefined,
      notes: f.notes.trim() || undefined,
      imgs: f.imgs.length ? f.imgs : undefined,
      source: existing?.source ?? base.source ?? 'manual',
    };
    setSaving(true);
    try {
      const saved = await saveTrade(rec);
      const c = calc(saved);
      toast({ title: `${editing ? 'Updated' : 'Saved'} ${symbolRoot(saved.symbol)} ${saved.side.toLowerCase()} ${money(c.pnl)}`, tone: c.pnl > 0 ? 'bull' : c.pnl < 0 ? 'bear' : 'neutral' });
      onSaved?.(saved);
      close();
    } catch (err) {
      setErrors({ form: `Couldn’t save: ${err instanceof Error ? err.message : 'try again'}` });
    } finally {
      setSaving(false);
    }
  }

  async function remove() {
    if (!existing) return;
    close();
    try {
      const undo = await deleteTrade(existing.id);
      toast({ title: `Deleted ${symbolRoot(existing.symbol)} trade`, action: { label: 'Undo', onClick: () => void undo() } });
    } catch (err) {
      toast({ title: 'Couldn’t delete the trade', body: err instanceof Error ? err.message : undefined, tone: 'bear' });
    }
  }

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      void submit();
    }
  };

  const c = parsed.c;
  const pts = parsed.ok ? signedPoints(parsed.t.entry, parsed.t.exit, f.side) : null;
  const pv = pointValueFor(f.symbol);
  const title = editing ? 'Edit trade' : base.setupId ? 'Log trade from setup' : 'Log trade';

  return (
    <Dialog
      open={open}
      onClose={close}
      title={title}
      description={base.setupId ? <span className="num">Linked to setup {base.setupId}</span> : editing ? `${existing!.date} · ${existing!.symbol}` : undefined}
      size="lg"
      dismissible={false}
      footer={
        <>
          {editing ? (
            <Button variant="danger" icon="trash" onClick={remove} className="mr-auto">
              Delete
            </Button>
          ) : null}
          <span className="mr-auto hidden items-center gap-1 text-11 text-faint sm:inline-flex">
            <Kbd>Ctrl</Kbd>
            <Kbd>Enter</Kbd> to save
          </span>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button variant="primary" loading={saving} onClick={() => void submit()}>
            {editing ? 'Save changes' : 'Save trade'}
          </Button>
        </>
      }
    >
      <form
        ref={formRef}
        noValidate
        onSubmit={submit}
        onKeyDown={onKeyDown}
        onPaste={(e) => {
          const files = imageFiles(e.clipboardData?.files);
          if (files.length) {
            e.preventDefault();
            void addFiles(files);
          }
        }}
        className="flex flex-col gap-3"
      >
        {/* Hidden submit so Enter in any input saves. */}
        <button type="submit" hidden aria-hidden tabIndex={-1} />

        <div className="grid grid-cols-2 gap-x-3 gap-y-2.5 sm:grid-cols-4">
          <Field label="Date" error={errors.date}>
            {(id) => <Input id={id} type="date" value={f.date} onChange={(e) => set('date', e.target.value)} invalid={!!errors.date} className="num" />}
          </Field>
          <Field label="Symbol" error={errors.symbol} hint={pv ? `$${pv}/pt` : f.symbol ? 'Not a known future' : undefined}>
            {(id) => (
              <>
                <Input
                  id={id}
                  data-autofocus={!editing && !base.setupId ? '' : undefined}
                  value={f.symbol}
                  onChange={(e) => onSymbol(e.target.value.toUpperCase())}
                  invalid={!!errors.symbol}
                  list="kz-symbols"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  placeholder="MNQ"
                  className="num"
                />
                <datalist id="kz-symbols">
                  {symbolOptions.map((o) => (
                    <option key={o} value={o} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label="Side">
            {() => (
              <Segmented
                label="Side"
                block
                value={f.side}
                onChange={(v) => set('side', v)}
                options={[
                  { value: 'Long', label: <span className={f.side === 'Long' ? 'text-bull' : undefined}>Long</span>, ariaLabel: 'Long' },
                  { value: 'Short', label: <span className={f.side === 'Short' ? 'text-bear' : undefined}>Short</span>, ariaLabel: 'Short' },
                ]}
              />
            )}
          </Field>
          <Field label="Contracts" error={errors.qty}>
            {(id) => <Input id={id} numeric inputMode="decimal" value={f.qty} onChange={(e) => set('qty', e.target.value)} invalid={!!errors.qty} />}
          </Field>

          <Field label="Entry" error={errors.entry}>
            {(id) => <Input id={id} data-autofocus={base.setupId && !editing ? '' : undefined} numeric inputMode="decimal" value={f.entry} onChange={(e) => set('entry', e.target.value)} invalid={!!errors.entry} />}
          </Field>
          <Field label="Exit" error={errors.exit}>
            {(id) => <Input id={id} numeric inputMode="decimal" value={f.exit} onChange={(e) => set('exit', e.target.value)} invalid={!!errors.exit} />}
          </Field>
          <Field label="Stop (for R)" error={errors.stop} hint={stopWrongSide ? <span className="text-warn">Stop is on the profit side</span> : undefined}>
            {(id) => <Input id={id} numeric inputMode="decimal" value={f.stop} onChange={(e) => set('stop', e.target.value)} invalid={!!errors.stop} />}
          </Field>
          <Field label="Fees" error={errors.fees}>
            {(id) => <Input id={id} numeric inputMode="decimal" suffix="$" value={f.fees} onChange={(e) => set('fees', e.target.value)} placeholder="0" invalid={!!errors.fees} />}
          </Field>

          <Field label="Entry time">
            {(id) => <Input id={id} type="time" value={f.time} onChange={(e) => set('time', e.target.value)} className="num" />}
          </Field>
          <Field label="Exit time">
            {(id) => <Input id={id} type="time" value={f.exitTime} onChange={(e) => set('exitTime', e.target.value)} className="num" />}
          </Field>
          <Field label="Point value" error={errors.mult} hint={!multTouched && pv ? 'Auto from symbol' : undefined}>
            {(id) => (
              <Input
                id={id}
                numeric
                inputMode="decimal"
                suffix="$"
                value={f.mult}
                placeholder="1"
                invalid={!!errors.mult}
                onChange={(e) => {
                  setMultTouched(true);
                  set('mult', e.target.value);
                }}
              />
            )}
          </Field>
          <Field label="Account">
            {(id) => <Select id={id} options={accountOptions} value={f.accountId} onChange={(v) => set('accountId', v)} />}
          </Field>
        </div>

        <Field label="Setup">
          {(id) => (
            <>
              <Input id={id} value={f.setupTag} onChange={(e) => set('setupTag', e.target.value)} list="kz-setups" autoComplete="off" placeholder="Asia sweep + MSS, FVG retrace, IFVG…" />
              <datalist id="kz-setups">
                {setupOptions.map((o) => (
                  <option key={o} value={o} />
                ))}
              </datalist>
            </>
          )}
        </Field>

        <fieldset className="flex flex-col gap-1">
          <legend className="mb-1 text-12 font-medium text-muted">Mistakes</legend>
          <div className="flex flex-wrap gap-1.5">
            {[...new Set([...MISTAKES, ...f.mistakes])].map((m) => (
              <Chip key={m} tone="bear" selected={f.mistakes.includes(m)} onChange={(on) => set('mistakes', on ? [...f.mistakes, m] : f.mistakes.filter((x) => x !== m))}>
                {m}
              </Chip>
            ))}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-end gap-x-6 gap-y-2.5">
          <Field label="Execution">{(id) => <RatingInput id={id} value={f.rating} onChange={(v) => set('rating', v)} />}</Field>
        </div>

        <Field label="Notes">
          {(id) => <Textarea id={id} rows={3} value={f.notes} onChange={(e) => set('notes', e.target.value)} placeholder="Why I took it, how I managed it, what I'd do differently…" />}
        </Field>

        <Field label="Chart screenshots">
          {() => <ScreenshotField paths={f.imgs} onChange={(p) => set('imgs', p)} uploading={uploading} onFiles={(fs) => void addFiles(fs)} />}
        </Field>

        {/* Live preview */}
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-ctl border border-line bg-line sm:grid-cols-5" aria-live="polite">
          <PreviewCell label="P&L" value={c ? money(c.pnl) : '—'} tone={c ? tone(c.pnl) : 'flat'} big />
          <PreviewCell label="R" value={c?.r != null ? fmtR(c.r) : '—'} tone={c?.r != null ? tone(c.r) : 'flat'} />
          <PreviewCell label="Move" value={pts != null ? `${pts > 0 ? '+' : pts < 0 ? '−' : ''}${fmtPoints(pts, f.symbol)}` : '—'} />
          <PreviewCell label="Risk" value={c?.risk ? money(c.risk, false) : '—'} />
          <PreviewCell label="Hold" value={c?.hold != null ? dur(c.hold) : '—'} />
        </div>
        {errors.form ? (
          <p role="alert" className="text-12 text-bear">
            {errors.form}
          </p>
        ) : null}
        {base.setupId ? (
          <p className="flex items-center gap-1.5 text-12 text-muted">
            <Badge tone="accent">Model</Badge> Entry and stop are prefilled from the detected setup. Add your actual fill and exit.
          </p>
        ) : null}
      </form>
    </Dialog>
  );
}

function PreviewCell({ label, value, tone: t, big }: { label: string; value: string; tone?: 'pos' | 'neg' | 'flat'; big?: boolean }) {
  return (
    <div className={cn('flex flex-col gap-0.5 bg-panel px-2.5 py-1.5', big && 'max-sm:col-span-2')}>
      <span className="label-caps">{label}</span>
      <span className={cn('num truncate', big ? 'text-15 font-medium' : 'text-13', t === 'pos' && 'text-bull', t === 'neg' && 'text-bear')}>{value}</span>
    </div>
  );
}
