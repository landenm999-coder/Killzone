/**
 * Backtest CLI over the fixture days (or any directory of day files in the same format).
 *
 *   npx tsx scripts/backtest.ts [--dir fixtures] [--fees 4.5] [--contracts 1] [--micro] [--tf 1m,5m]
 *                               [--all-sessions] [--smt] [--bias] [--ce] [--min-rr 2] [--trades]
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatEt, type BacktestGroupStats, type EngineConfig, type QualifiedBar, type Timeframe } from '../packages/core/src/index';
import { DEFAULT_ENGINE_CONFIG, backtest } from '../packages/engine/src/index';

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string, dflt: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : dflt;
};

const dir = opt('dir', 'fixtures');
const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as { days: { file: string }[] };
const NQ: QualifiedBar[] = [];
const ES: QualifiedBar[] = [];
for (const d of manifest.days) {
  const f = JSON.parse(readFileSync(join(dir, d.file), 'utf8'));
  NQ.push(...f.bars.NQ);
  ES.push(...f.bars.ES);
}

const config: EngineConfig = {
  ...DEFAULT_ENGINE_CONFIG,
  entryTimeframes: opt('tf', DEFAULT_ENGINE_CONFIG.entryTimeframes.join(',')).split(',') as Timeframe[],
  killzoneOnly: !flag('all-sessions'),
  requireSmt: flag('smt'),
  requireBias: flag('bias'),
  entryMode: flag('ce') ? 'ce' : 'edge',
  minRR: Number(opt('min-rr', String(DEFAULT_ENGINE_CONFIG.minRR))),
};

const t0 = performance.now();
const res = backtest({
  bars: { NQ, ES },
  config,
  fees: Number(opt('fees', '0')),
  contracts: Number(opt('contracts', '1')),
  symbols: flag('micro') ? { NQ: 'MNQ', ES: 'MES' } : undefined,
});
const ms = performance.now() - t0;
const s = res.stats;

const usd = (x: number) => `${x < 0 ? '-' : ''}$${Math.abs(x).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;

function table(title: string, rows: [string, BacktestGroupStats][]): void {
  if (rows.length === 0) return;
  const head = ['', 'trades', 'win%', 'avgR', 'totalR', 'net', 'PF'];
  const body = rows.map(([k, g]) => [k, String(g.trades), pct(g.winRate), g.avgR.toFixed(2), g.totalR.toFixed(2), usd(g.netPnl), g.profitFactor === null ? '-' : g.profitFactor.toFixed(2)]);
  const w = head.map((h, i) => Math.max(h.length, ...body.map((r) => r[i].length)));
  const line = (r: string[]) => r.map((c, i) => (i === 0 ? c.padEnd(w[i]) : c.padStart(w[i]))).join('  ');
  console.log(`\n${title}`);
  console.log(line(head));
  console.log(w.map((x) => '-'.repeat(x)).join('  '));
  for (const r of body) console.log(line(r));
}

console.log(`Killzone backtest: ${manifest.days.length} days, ${NQ.length} NQ / ${ES.length} ES 1m bars, ${ms.toFixed(0)} ms`);
console.log(`Config: tf ${config.entryTimeframes.join('+')}, ${config.killzoneOnly ? 'killzones only' : 'all sessions'}, entry ${config.entryMode}, minRR ${config.minRR}${config.requireSmt ? ', SMT required' : ''}${config.requireBias ? ', bias required' : ''}`);
console.log(`Setups ${s.setups}: ${Object.entries(s.byStage).map(([k, v]) => `${k} ${v}`).join(', ')}`);
console.log('');
const summary: [string, string][] = [
  ['Trades', String(s.trades)],
  ['Win rate', pct(s.winRate)],
  ['Avg R / expectancy R', `${s.avgR.toFixed(2)} R`],
  ['Avg win / avg loss', `${s.avgWinR.toFixed(2)} R / ${s.avgLossR.toFixed(2)} R`],
  ['Expectancy $', usd(s.expectancyUsd)],
  ['Net P&L', usd(s.netPnl)],
  ['Profit factor', s.profitFactor === null ? '- (no losses)' : s.profitFactor.toFixed(2)],
  ['Max drawdown', `${usd(s.maxDrawdownUsd)} / ${s.maxDrawdownR.toFixed(2)} R`],
];
for (const [k, v] of summary) console.log(`${k.padEnd(22)} ${v}`);

table('By session', Object.entries(s.bySession));
table('By level', Object.entries(s.byLevelKind));
table('By score', Object.entries(s.byScoreBucket));
table('By direction', Object.entries(s.byDirection));
table('By weekday', Object.entries(s.byWeekday));
table('By root', Object.entries(s.byRoot));

if (flag('trades')) {
  console.log('\nTrades');
  for (const t of res.trades) {
    console.log(`${formatEt(t.entryT)}  ${t.symbol.padEnd(3)} ${t.tf.padEnd(3)} ${t.direction.padEnd(5)} ${t.levelKind.padEnd(7)} score ${String(t.score).padStart(3)}  entry ${t.entry.toFixed(2)} stop ${t.stop.toFixed(2)} exit ${t.exit.toFixed(2)}  ${t.outcome.padEnd(4)} ${t.r.toFixed(2).padStart(6)}R ${usd(t.pnl).padStart(11)}`);
  }
}
