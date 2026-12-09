/**
 * @kz/engine: TJR detection engine + backtester. Pure TypeScript, depends on @kz/core only.
 * Public surface per docs/API.md; the building blocks are exported too for tests and tooling.
 */
export * from './config';
export * from './sessions';
export * from './resample';
export * from './engine';
export * from './backtest';
export { detectSwings, type SwingEx } from './swings';
export { detectFvgs, type FvgEx } from './fvg';
export { displacementAt, type Displacement } from './displacement';
export { detectBreaks, type BreakEx } from './structure';
export { buildLevels, levelActive, levelTakenBy } from './levels';
export { detectSweeps, type SweepEx } from './sweeps';
export { smtForSweep } from './smt';
export { biasAt, biasTrend, drawOnLiquidity } from './bias';
export { scoreSetup, scoreBucket } from './scoring';
export { runSetups, setupId } from './setups';
// Re-exported from core because the API contract lists them on @kz/engine.
export { INSTRUMENTS, etParts } from '@kz/core';
export type { BacktestResult, BacktestTrade, BacktestStats, BacktestGroupStats } from '@kz/core';
