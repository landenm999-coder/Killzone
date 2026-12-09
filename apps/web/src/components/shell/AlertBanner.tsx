'use client';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Alert } from '@kz/core';
import { Badge, Button, IconButton, QualityBadge, cn, fmtPrice, fmtTime } from '@/components/ui';
import { ALERT_KIND_LABEL, alertTitle, alertTone } from './AlertList';
import { markRead, useLatestAlert, useSettings, useSnapshot } from './runtime';
import { playAlertTone, unlockAudio } from './sound';

const SHOW_MS = 9000;

/**
 * Global alert banner under the top strip: the newest alert slides in, a short
 * synthesised tone plays (if sound is on), and it auto-hides after 9 s.
 */
export function AlertBanner() {
  const latest = useLatestAlert();
  const settings = useSettings();
  const snap = useSnapshot();
  const router = useRouter();
  const [shown, setShown] = useState<Alert | null>(null);
  const seen = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const u = () => unlockAudio();
    window.addEventListener('pointerdown', u, { once: false, passive: true });
    window.addEventListener('keydown', u);
    return () => {
      window.removeEventListener('pointerdown', u);
      window.removeEventListener('keydown', u);
    };
  }, []);

  useEffect(() => {
    if (!latest || latest.id === seen.current) return;
    seen.current = latest.id;
    const kinds = settings?.notifications.kinds;
    if (kinds && !kinds.includes(latest.kind) && latest.kind !== 'risk') return;
    setShown(latest);
    if (settings?.notifications.sound !== false) {
      const s = latest.setupId ? snap?.setups.find((x) => x.id === latest.setupId) : null;
      playAlertTone(latest.kind, s?.stage === 'won' ? 'won' : s?.stage === 'lost' ? 'lost' : /lost|stop/i.test(latest.title) ? 'lost' : 'won');
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setShown(null), SHOW_MS);
    // snap/settings intentionally read at alert time only
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [latest]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
  }, []);

  if (!shown) return <div aria-live="assertive" className="sr-only" />;
  const setup = shown.setupId ? snap?.setups.find((s) => s.id === shown.setupId) : null;
  const tone = alertTone(shown, setup);
  const bar = tone === 'bull' ? 'bg-bull' : tone === 'bear' ? 'bg-bear' : tone === 'warn' ? 'bg-warn' : 'bg-text';
  const open = () => {
    void markRead([shown.id]);
    setShown(null);
    if (shown.setupId) router.push(`/desk?setup=${encodeURIComponent(shown.setupId)}`);
  };
  return (
    <div aria-live="assertive" className="pointer-events-none fixed inset-x-0 top-11 z-50 flex justify-center px-2 pt-2 md:left-16">
      <div
        role="alert"
        key={shown.id}
        className="pointer-events-auto relative flex w-full max-w-[720px] items-center gap-3 overflow-hidden rounded-panel bg-raised py-2 pl-4 pr-2 shadow-pop animate-in-slide"
      >
        <span aria-hidden className={cn('absolute inset-y-0 left-0 w-[3px]', bar)} />
        <div className="flex shrink-0 flex-col items-start gap-1">
          <Badge tone={tone === 'neutral' ? 'muted' : tone}>{ALERT_KIND_LABEL[shown.kind]}</Badge>
          <span className="num text-11 text-muted">{fmtTime(shown.t)}</span>
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-13 font-medium">
            {shown.root ? <span className="num mr-1.5 text-muted">{shown.root}</span> : null}
            {alertTitle(shown)}
          </p>
          <p className="truncate text-12 text-muted">{shown.body}</p>
        </div>
        {shown.price !== undefined ? <span className="num hidden text-15 font-medium sm:block">{fmtPrice(shown.price)}</span> : null}
        <QualityBadge quality={shown.quality} compact />
        {shown.setupId ? (
          <Button size="sm" onClick={open}>
            Show
          </Button>
        ) : null}
        <IconButton icon="x" size="sm" label="Dismiss alert" onClick={() => setShown(null)} />
      </div>
    </div>
  );
}
