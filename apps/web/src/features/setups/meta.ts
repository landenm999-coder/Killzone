import type { Setup, SetupStage } from '@kz/core';
import type { Tone } from '@/components/ui';
import { LEVEL_LABEL } from '@/features/chart/model';

export const STAGE_ORDER: SetupStage[] = ['triggered', 'armed', 'shifted', 'swept', 'won', 'lost', 'invalidated', 'expired'];

export const STAGE_META: Record<SetupStage, { label: string; tone: Tone; pulse?: boolean; help: string }> = {
  swept: { label: 'Swept', tone: 'muted', help: 'A liquidity level was swept and reclaimed. Waiting for a market structure shift.' },
  shifted: { label: 'Shifted', tone: 'muted', help: 'MSS with displacement after the sweep. Waiting for an entry zone with enough R:R.' },
  armed: { label: 'Armed', tone: 'neutral', help: 'Entry zone, stop and targets are set. Waiting for price to retrace into the zone.' },
  triggered: { label: 'Triggered', tone: 'warn', pulse: true, help: 'Price traded into the entry zone. Managing to target 1 or stop.' },
  won: { label: 'Won', tone: 'bull', help: 'Target 1 hit before the stop.' },
  lost: { label: 'Lost', tone: 'bear', help: 'Stop hit before target 1.' },
  invalidated: { label: 'Invalidated', tone: 'muted', help: 'Price closed beyond the stop or through the zone before triggering.' },
  expired: { label: 'Expired', tone: 'muted', help: 'Not triggered in time or the killzone ended.' },
};

export const SESSION_LABEL: Record<string, string> = {
  asia: 'Asia',
  london: 'London',
  nyPre: 'NY pre-open',
  nyAM: 'NY AM',
  nyLunch: 'NY lunch',
  nyPM: 'NY PM',
};

/** "Asia H swept → MSS → FVG" */
export function setupStory(s: Setup): string {
  const parts = [`${LEVEL_LABEL[s.sweep.level.kind]} swept`];
  if (s.shift) parts.push(s.shift.kind === 'MSS' ? 'MSS' : 'BOS');
  if (s.entryZone) parts.push(s.entryZone.kind === 'BOS_RETEST' ? 'BOS retest' : s.entryZone.kind);
  if (s.smt) parts.push('SMT');
  return parts.join(' · ');
}

export const isClosed = (s: Setup) => ['won', 'lost', 'invalidated', 'expired'].includes(s.stage);

/** Score buckets for colouring the meter: only state, not decoration. */
export function scoreTone(score: number): 'text' | 'warn' {
  return score >= 70 ? 'text' : 'warn';
}
