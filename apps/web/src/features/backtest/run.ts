'use client';
import type { BacktestResult } from '@kz/core';
import { backtest, type BacktestInput } from '@kz/engine';

let worker: Worker | null = null;
let seq = 0;

function getWorker(): Worker | null {
  if (worker) return worker;
  try {
    worker = new Worker(new URL('./backtest.worker.ts', import.meta.url), { type: 'module' });
    return worker;
  } catch {
    return null;
  }
}

/** Run in a Web Worker (the engine over days of 1m bars takes well over 200 ms); falls back to the main thread. */
export function runBacktest(input: BacktestInput): Promise<{ result: BacktestResult; ms: number; where: 'worker' | 'main' }> {
  const w = getWorker();
  if (!w) {
    const t0 = performance.now();
    return Promise.resolve({ result: backtest(input), ms: performance.now() - t0, where: 'main' });
  }
  const id = ++seq;
  return new Promise((resolve, reject) => {
    const onMsg = (e: MessageEvent<{ id: number; ok: boolean; result?: BacktestResult; ms?: number; error?: string }>) => {
      if (e.data.id !== id) return;
      w.removeEventListener('message', onMsg);
      w.removeEventListener('error', onErr);
      if (e.data.ok && e.data.result) resolve({ result: e.data.result, ms: e.data.ms ?? 0, where: 'worker' });
      else reject(new Error(e.data.error ?? 'Backtest failed'));
    };
    const onErr = (e: ErrorEvent) => {
      w.removeEventListener('message', onMsg);
      w.removeEventListener('error', onErr);
      worker?.terminate();
      worker = null;
      // Worker could not load (old browser / bundler); run inline instead.
      try {
        const t0 = performance.now();
        resolve({ result: backtest(input), ms: performance.now() - t0, where: 'main' });
      } catch (err) {
        reject(err instanceof Error ? err : new Error(e.message));
      }
    };
    w.addEventListener('message', onMsg);
    w.addEventListener('error', onErr);
    w.postMessage({ id, input });
  });
}

/** Cancel an in-flight run by killing the worker. */
export function cancelBacktest() {
  worker?.terminate();
  worker = null;
}
