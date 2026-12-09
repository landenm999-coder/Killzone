'use client';
/**
 * Alert tones synthesised with WebAudio (no audio files). Short, soft sine
 * blips: rising for entries/triggers, falling for invalidations/losses, a
 * single tone for informational alerts. The context is unlocked on the first
 * user gesture (browsers block audio before that).
 */
import type { AlertKind } from '@kz/core';

let ctx: AudioContext | null = null;

function ac(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!ctx) {
    const C = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!C) return null;
    ctx = new C();
  }
  return ctx;
}

export function unlockAudio() {
  const c = ac();
  if (c && c.state === 'suspended') void c.resume();
}

function blip(c: AudioContext, freq: number, at: number, dur = 0.11, gain = 0.07) {
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = 'sine';
  o.frequency.setValueAtTime(freq, at);
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(c.destination);
  o.start(at);
  o.stop(at + dur + 0.02);
}

export function playAlertTone(kind: AlertKind, outcome?: 'won' | 'lost') {
  const c = ac();
  if (!c || c.state !== 'running') return;
  const t = c.currentTime + 0.01;
  switch (kind) {
    case 'trigger':
    case 'armed':
      blip(c, 660, t);
      blip(c, 880, t + 0.12);
      if (kind === 'trigger') blip(c, 1100, t + 0.24, 0.14);
      break;
    case 'outcome':
      if (outcome === 'lost') {
        blip(c, 660, t);
        blip(c, 440, t + 0.13, 0.16);
      } else {
        blip(c, 880, t);
        blip(c, 1320, t + 0.12, 0.18);
      }
      break;
    case 'invalidated':
    case 'risk':
      blip(c, 520, t);
      blip(c, 390, t + 0.13);
      break;
    default:
      blip(c, 740, t, 0.12, 0.05);
  }
}
