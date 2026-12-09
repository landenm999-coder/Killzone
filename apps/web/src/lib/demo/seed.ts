/** Deterministic sample journal for demo mode, so the journal and analytics pages have something to show. */
import type { JournalDay, Trade } from '@kz/core';

interface Row { d: string; time: string; exit: string; sym: 'NQ' | 'MNQ' | 'ES' | 'MES'; side: 'Long' | 'Short'; qty: number; entry: number; exit_: number; stop: number; tag: string; mistakes?: string[]; rating: number; notes?: string }

const MULT = { NQ: 20, MNQ: 2, ES: 50, MES: 5 } as const;
const FEE = { NQ: 4.5, MNQ: 1.24, ES: 4.5, MES: 1.24 } as const;

const ROWS: Row[] = [
  // Times are America/Denver (the default timezone). Dates/prices match the demo fixture days and their planted setups.
  { d: '2026-10-29', time: '07:51', exit: '08:09', sym: 'MNQ', side: 'Short', qty: 4, entry: 21603.75, exit_: 21552.75, stop: 21623.75, tag: 'London high sweep + MSS', rating: 5, notes: "London high swept 09:45, MSS with displacement, FVG retrace, target hit" },
  { d: '2026-10-30', time: '07:56', exit: '08:14', sym: 'MNQ', side: 'Long', qty: 4, entry: 21406.25, exit_: 21457, stop: 21386.25, tag: 'London low sweep + MSS', rating: 5, notes: "London low swept 09:50, MSS up, FVG retrace, target hit" },
  { d: '2026-11-02', time: '01:16', exit: '01:34', sym: 'MNQ', side: 'Long', qty: 4, entry: 21509.75, exit_: 21588, stop: 21489.75, tag: 'Asia low sweep + FVG', rating: 5, notes: "Asia low swept 03:10 in the London killzone (first day after DST ends), target hit" },
  { d: '2026-11-03', time: '08:06', exit: '08:24', sym: 'MNQ', side: 'Short', qty: 4, entry: 21569.75, exit_: 21525.5, stop: 21589.75, tag: 'London high sweep + MSS', rating: 5, notes: "NQ sweeps London high 10:00 while ES fails to (bearish SMT), target hit" },
  { d: '2026-11-04', time: '07:33', exit: '07:36', sym: 'MNQ', side: 'Long', qty: 6, entry: 21566.75, exit_: 21574.75, stop: 21554.75, tag: 'Outside model', mistakes: ['No setup', 'Oversized'], rating: 1, notes: "Chased the open. No sweep." },
  { d: '2026-11-05', time: '08:01', exit: '08:07', sym: 'MNQ', side: 'Long', qty: 4, entry: 21425.5, exit_: 21405.5, stop: 21405.5, tag: 'London low sweep + MSS', rating: 3, notes: "London low swept 09:55, MSS up, FVG retrace triggers, then the stop is hit" },
  { d: '2026-11-10', time: '08:41', exit: '08:49', sym: 'MNQ', side: 'Short', qty: 5, entry: 21416.0, exit_: 21403.75, stop: 21428.0, tag: 'Outside model', mistakes: ['Revenge trade'], rating: 1, notes: "Forced it after missing the move." },
  { d: '2026-11-11', time: '08:21', exit: '08:39', sym: 'MNQ', side: 'Long', qty: 4, entry: 21301.75, exit_: 21362, stop: 21281.75, tag: 'London low sweep + MSS', rating: 5, notes: "London low swept 10:15, MSS up, FVG retrace, target hit" },
];

export function seedTrades(): Trade[] {
  return ROWS.map((r, i) => ({
    id: `demo-${i + 1}`,
    accountId: 'paper-default',
    date: r.d,
    time: r.time,
    exitTime: r.exit,
    symbol: r.sym,
    side: r.side,
    qty: r.qty,
    entry: r.entry,
    exit: r.exit_,
    stop: r.stop,
    fees: +(FEE[r.sym] * r.qty).toFixed(2),
    mult: MULT[r.sym],
    setupTag: r.tag,
    mistakes: r.mistakes ?? [],
    rating: r.rating,
    notes: r.notes,
    imgs: [],
    source: 'manual',
  }));
}

export function seedJournal(): JournalDay[] {
  return [
    { date: '2026-11-03', plan: 'Bias bearish under PDH. Watching the London high for a sweep into the NY open; check ES for SMT.', review: 'NQ ran the London high, ES did not. Waited for the MSS and the FVG retrace, held to T1.', mood: ['Calm', 'Focused'] },
    { date: '2026-11-04', plan: 'No clear draw. Only trade a clean sweep of a session level.', review: 'Chased the open with no sweep and oversized. Sat out after that.', mood: ['Impatient'] },
  ];
}
