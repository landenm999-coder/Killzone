/// <reference lib="webworker" />
import { backtest, type BacktestInput } from '@kz/engine';

/** Runs the backtest off the main thread. Message in: BacktestInput; out: { ok, result, ms } | { ok: false, error }. */
self.onmessage = (e: MessageEvent<{ id: number; input: BacktestInput }>) => {
  const t0 = performance.now();
  try {
    const result = backtest(e.data.input);
    (self as unknown as Worker).postMessage({ id: e.data.id, ok: true, result, ms: performance.now() - t0 });
  } catch (err) {
    (self as unknown as Worker).postMessage({ id: e.data.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
