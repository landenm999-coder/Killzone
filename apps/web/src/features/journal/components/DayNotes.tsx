'use client';
import { useEffect, useRef, useState } from 'react';
import type { JournalDay } from '@kz/core';
import { Chip, Field, Icon, Textarea, cn } from '@/components/ui';
import { MOODS } from '@/features/trades/lib/constants';
import { getJournalDay, persistJournalDay, setJournalDayLocal } from '@/features/trades/store';

type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

/** Plan / review / mood with debounced autosave and a visible saved indicator. */
export function DayNotes({ date, loaded, savedAtLabel }: { date: string; loaded: boolean; savedAtLabel: (t: number) => string }) {
  const [d, setD] = useState<JournalDay>(() => getJournalDay(date));
  const [state, setState] = useState<SaveState>('idle');
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pending = useRef<JournalDay | null>(null);

  const flush = async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const p = pending.current;
    if (!p) return;
    pending.current = null;
    setState('saving');
    try {
      await persistJournalDay(p);
      setSavedAt(Date.now());
      setState((s) => (s === 'saving' ? 'saved' : s));
    } catch {
      setState('error');
      pending.current = p;
    }
  };

  // Switch day: flush the old one, load the new one once the month is loaded.
  useEffect(() => {
    setD(getJournalDay(date));
    setState('idle');
    setSavedAt(null);
    return () => {
      void flush();
    };
  }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (loaded && !pending.current) setD(getJournalDay(date));
  }, [loaded, date]);
  useEffect(() => {
    const before = () => void flush();
    window.addEventListener('beforeunload', before);
    return () => window.removeEventListener('beforeunload', before);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const update = (patch: Partial<JournalDay>, immediate = false) => {
    const next = { ...d, ...patch, date };
    setD(next);
    setJournalDayLocal(next);
    pending.current = next;
    setState('dirty');
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), immediate ? 0 : 700);
  };

  const status =
    state === 'dirty' || state === 'saving' ? (
      <span className="text-faint">Saving…</span>
    ) : state === 'saved' && savedAt ? (
      <span className="inline-flex items-center gap-1 text-muted">
        <Icon name="check" size={12} /> Saved {savedAtLabel(savedAt)}
      </span>
    ) : state === 'error' ? (
      <button type="button" onClick={() => void flush()} className="text-bear hover:underline">
        Not saved. Retry
      </button>
    ) : null;

  return (
    <div className="flex flex-col gap-3 p-3">
      <Field label={<span className="flex items-center gap-2">Pre-market plan</span>}>
        {(id) => (
          <Textarea
            id={id}
            rows={4}
            value={d.plan}
            disabled={!loaded}
            onChange={(e) => update({ plan: e.target.value })}
            onBlur={() => void flush()}
            placeholder="Bias, draw on liquidity, levels (PDH/PDL, Asia, London), which killzone, max loss for the day"
          />
        )}
      </Field>
      <Field label="End-of-day review">
        {(id) => (
          <Textarea id={id} rows={4} value={d.review} disabled={!loaded} onChange={(e) => update({ review: e.target.value })} onBlur={() => void flush()} placeholder="Did I follow the model? What went well, what to change" />
        )}
      </Field>
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-12 font-medium text-muted">How I felt</legend>
        <div className="flex flex-wrap gap-1.5">
          {MOODS.map((m) => (
            <Chip key={m} selected={d.mood.includes(m)} disabled={!loaded} onChange={(on) => update({ mood: on ? [...d.mood, m] : d.mood.filter((x) => x !== m) }, true)}>
              {m}
            </Chip>
          ))}
        </div>
      </fieldset>
      <p className={cn('min-h-4 text-11')} aria-live="polite">
        {status}
      </p>
    </div>
  );
}
