/**
 * Pure setup diff → alert logic, shared by the server scanner (/api/scan) and demo replay.
 * Re-running the engine from scratch yields setups with deterministic ids; comparing them with what
 * was stored tells us which stage transitions are new. Alert keys are `${setupId}:${stage}` so
 * repeated scans can never alert twice for the same transition.
 */
import { ACTIVE_STAGES } from '@kz/core';
import type { Alert, AlertKind, NotificationSettings, Setup, SetupStage } from '@kz/core';

export const STAGE_ALERT_KIND: Record<SetupStage, AlertKind | null> = {
  swept: 'sweep',
  shifted: 'shift',
  armed: 'armed',
  triggered: 'trigger',
  won: 'outcome',
  lost: 'outcome',
  invalidated: 'invalidated',
  expired: null,
};

export interface AlertDraft extends Alert {
  /** Idempotency key, unique per user. */
  key: string;
  /** Setup score at alert time (for notification filtering). */
  score?: number;
}

export interface DiffInput {
  /** Setups as last stored. */
  prev: Iterable<Setup>;
  /** Fresh engine output. */
  next: Setup[];
  /** Scan time (market clock). */
  asOf: number;
  /** Real (delayed) futures bars exist up to this time; synthetic setups older than this that vanished diverged. */
  realThrough?: number | null;
  /** Transitions older than this are stored but not alerted (cold start / backfill). Default 20 min. */
  maxAlertAgeMs?: number;
  /** Active setups not seen for this long are expired. Default 12 h. */
  staleAfterMs?: number;
}

export interface DiffResult {
  /** Setups to insert/update. */
  upserts: Setup[];
  alerts: AlertDraft[];
}

const fmt = (n: number | undefined) => (n == null ? '—' : n.toFixed(2));
const isActive = (s: SetupStage) => (ACTIVE_STAGES as readonly string[]).includes(s);

function stageTime(s: Setup, stage: SetupStage): number {
  for (let i = s.events.length - 1; i >= 0; i--) if (s.events[i].stage === stage) return s.events[i].t;
  return s.updatedAt;
}

function sameSetup(a: Setup, b: Setup): boolean {
  return a.stage === b.stage && a.score === b.score && a.updatedAt === b.updatedAt && a.quality === b.quality &&
    !!a.confirmed === !!b.confirmed && !!a.diverged === !!b.diverged && a.events.length === b.events.length &&
    a.entry === b.entry && a.stop === b.stop;
}

export function diffSetups(input: DiffInput): DiffResult {
  const maxAge = input.maxAlertAgeMs ?? 20 * 60_000;
  const staleAfter = input.staleAfterMs ?? 12 * 3_600_000;
  const prev = new Map<string, Setup>();
  for (const p of input.prev) prev.set(p.id, p);
  const upserts: Setup[] = [];
  const alerts: AlertDraft[] = [];
  const seen = new Set<string>();

  for (const raw of input.next) {
    seen.add(raw.id);
    const p = prev.get(raw.id);
    const n: Setup = { ...raw };
    // Carry confirmation flags; upgrade synthetic → confirmed when the real bars reproduce it.
    if (p?.confirmed) n.confirmed = true;
    if (p && p.quality === 'synthetic' && n.quality !== 'synthetic') n.confirmed = true;
    if (p?.diverged && n.diverged == null) n.diverged = p.diverged;

    if (p && sameSetup(p, n)) continue;
    upserts.push(n);

    if (p && p.stage === n.stage) {
      if (n.confirmed && !p.confirmed && isActive(n.stage)) {
        alerts.push(makeAlert(n, 'system', `${n.root} ${n.direction} confirmed on futures bars`, n.updatedAt, `${n.id}:confirmed`, input.asOf));
      }
      continue;
    }
    const kind = STAGE_ALERT_KIND[n.stage];
    if (!kind) continue;
    const t = stageTime(n, n.stage);
    if (t < input.asOf - maxAge) continue;
    alerts.push(makeAlert(n, kind, null, t, `${n.id}:${n.stage}`, input.asOf));
  }

  for (const p of prev.values()) {
    if (seen.has(p.id) || !isActive(p.stage)) continue;
    const real = input.realThrough;
    if (p.quality === 'synthetic' && real != null && real >= p.sweep.t + 60_000) {
      const t = input.asOf;
      const n: Setup = {
        ...p, stage: 'invalidated', diverged: true, updatedAt: t, closedAt: t,
        events: [...p.events, { t, stage: 'invalidated', note: 'Not reproduced on delayed futures bars (synthetic diverged)' }],
      };
      upserts.push(n);
      alerts.push(makeAlert(n, 'invalidated', `${p.root} ${p.direction} diverged on futures bars`, t, `${p.id}:diverged`, input.asOf));
    } else if (p.updatedAt < input.asOf - staleAfter) {
      const t = input.asOf;
      upserts.push({ ...p, stage: 'expired', updatedAt: t, closedAt: t, events: [...p.events, { t, stage: 'expired', note: 'No longer active' }] });
    }
  }
  return { upserts, alerts };
}

export function alertTitle(s: Setup, stage: SetupStage = s.stage): string {
  const side = s.direction === 'long' ? 'long' : 'short';
  switch (stage) {
    case 'swept': return `${s.root} ${s.sweep.level.kind} swept`;
    case 'shifted': return `${s.root} ${side} MSS`;
    case 'armed': return `${s.root} ${side} armed · ${s.score}`;
    case 'triggered': return `${s.root} ${side} triggered`;
    case 'won': return `${s.root} ${side} hit T1`;
    case 'lost': return `${s.root} ${side} stopped`;
    case 'invalidated': return `${s.root} ${side} invalidated`;
    case 'expired': return `${s.root} ${side} expired`;
  }
}

export function alertBody(s: Setup): string {
  const parts: string[] = [];
  parts.push(`Swept ${s.sweep.level.kind} ${fmt(s.sweep.level.price)}`);
  if (s.shift) parts.push(`${s.shift.kind} ${s.tf}`);
  if (s.entry != null) parts.push(`entry ${fmt(s.entry)} stop ${fmt(s.stop)}${s.targets[0] ? ` T1 ${fmt(s.targets[0].price)}` : ''}`);
  if (s.rr != null) parts.push(`${s.rr.toFixed(1)}R`);
  if (s.smt) parts.push('SMT');
  const q = s.quality === 'synthetic' ? (s.confirmed ? 'synthetic, confirmed' : 'synthetic') : s.quality;
  parts.push(q);
  return parts.join(' · ');
}

function makeAlert(s: Setup, kind: AlertKind, title: string | null, t: number, key: string, _asOf: number): AlertDraft {
  const ev = [...s.events].reverse().find((e) => e.stage === s.stage);
  return {
    id: key,
    key,
    setupId: s.id,
    kind,
    t,
    root: s.root,
    title: title ?? alertTitle(s),
    body: kind === 'outcome' && ev ? `${ev.note} · ${alertBody(s)}` : alertBody(s),
    price: ev?.price ?? s.entry ?? s.sweep.extreme,
    quality: s.quality,
    score: s.score,
  };
}

/* ───────────────────────── Notification filter ───────────────────────── */

function minutesInZone(t: number, timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(t));
    const hh = +(parts.find((p) => p.type === 'hour')?.value ?? 0);
    const mm = +(parts.find((p) => p.type === 'minute')?.value ?? 0);
    return hh * 60 + mm;
  } catch {
    return new Date(t).getUTCHours() * 60 + new Date(t).getUTCMinutes();
  }
}

const toMin = (s: string) => {
  const [h, m] = s.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

export function inQuietHours(t: number, quiet: NotificationSettings['quietHours'], timeZone: string): boolean {
  if (!quiet?.start || !quiet?.end) return false;
  const x = minutesInZone(t, timeZone);
  const a = toMin(quiet.start), b = toMin(quiet.end);
  return a <= b ? x >= a && x < b : x >= a || x < b;
}

/** Whether an alert should produce a push notification (the alert row is always stored). */
export function shouldNotify(a: Pick<AlertDraft, 'kind' | 'score' | 't'>, n: NotificationSettings, timeZone: string, now: number): boolean {
  if (!n.push) return false;
  if (!n.kinds.includes(a.kind)) return false;
  if (a.score != null && a.kind !== 'outcome' && a.score < n.minScore) return false;
  if (inQuietHours(now, n.quietHours, timeZone)) return false;
  return true;
}
