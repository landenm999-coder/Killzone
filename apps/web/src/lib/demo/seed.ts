/** Deterministic sample journal for demo mode, so the journal and analytics pages have something to show. */
import type { JournalDay, Trade } from '@kz/core';

interface Row { d: string; time: string; exit: string; sym: 'NQ' | 'MNQ' | 'ES' | 'MES'; side: 'Long' | 'Short'; qty: number; entry: number; exit_: number; stop: number; tag: string; mistakes?: string[]; rating: number; notes?: string }

const MULT = { NQ: 20, MNQ: 2, ES: 50, MES: 5 } as const;
const FEE = { NQ: 4.5, MNQ: 1.24, ES: 4.5, MES: 1.24 } as const;

const ROWS: Row[] = [
  { d: '2026-11-17', time: '09:52', exit: '10:14', sym: 'MNQ', side: 'Long', qty: 4, entry: 20812.25, exit_: 20861.5, stop: 20795.0, tag: 'London low sweep + MSS', rating: 4, notes: 'Clean sweep of London low, waited for the FVG retrace.' },
  { d: '2026-11-18', time: '10:03', exit: '10:11', sym: 'MNQ', side: 'Short', qty: 4, entry: 20944.0, exit_: 20958.25, stop: 20957.0, tag: 'PDH sweep + MSS', mistakes: ['Early entry'], rating: 2, notes: 'Entered before the MSS closed.' },
  { d: '2026-11-19', time: '09:41', exit: '10:02', sym: 'MES', side: 'Long', qty: 5, entry: 5982.5, exit_: 5994.0, stop: 5978.0, tag: 'Asia low sweep + FVG', rating: 4 },
  { d: '2026-11-20', time: '13:48', exit: '14:20', sym: 'MNQ', side: 'Short', qty: 3, entry: 21003.75, exit_: 20968.0, stop: 21016.0, tag: 'NY AM high sweep (PM)', rating: 5 },
  { d: '2026-11-21', time: '09:35', exit: '09:38', sym: 'MNQ', side: 'Long', qty: 6, entry: 20890.0, exit_: 20874.5, stop: 20877.0, tag: 'Outside model', mistakes: ['No setup', 'Oversized'], rating: 1, notes: 'Chased the open. No sweep.' },
  { d: '2026-11-24', time: '10:12', exit: '10:40', sym: 'MNQ', side: 'Long', qty: 4, entry: 20755.5, exit_: 20806.25, stop: 20740.0, tag: 'London low sweep + MSS', rating: 5 },
  { d: '2026-11-25', time: '09:58', exit: '10:21', sym: 'MES', side: 'Short', qty: 6, entry: 6011.25, exit_: 6003.0, stop: 6015.5, tag: 'PDH sweep + MSS', rating: 4 },
  { d: '2026-11-26', time: '10:30', exit: '10:44', sym: 'MNQ', side: 'Short', qty: 4, entry: 20990.0, exit_: 21003.0, stop: 21002.5, tag: 'EQH sweep + IFVG', mistakes: ['Moved stop'], rating: 2 },
  { d: '2026-12-01', time: '09:47', exit: '10:09', sym: 'MNQ', side: 'Long', qty: 4, entry: 21102.0, exit_: 21148.75, stop: 21088.0, tag: 'Asia low sweep + FVG', rating: 5, notes: 'SMT with ES at the sweep.' },
  { d: '2026-12-02', time: '10:05', exit: '10:18', sym: 'NQ', side: 'Short', qty: 1, entry: 21230.25, exit_: 21214.0, stop: 21241.0, tag: 'PDH sweep + MSS', rating: 3 },
  { d: '2026-12-03', time: '09:39', exit: '09:44', sym: 'MNQ', side: 'Short', qty: 5, entry: 21190.0, exit_: 21203.75, stop: 21201.0, tag: 'Outside model', mistakes: ['Revenge trade'], rating: 1 },
  { d: '2026-12-04', time: '09:53', exit: '10:26', sym: 'MNQ', side: 'Long', qty: 4, entry: 21066.5, exit_: 21109.0, stop: 21052.25, tag: 'London low sweep + MSS', rating: 4 },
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
    { date: '2026-12-03', plan: 'Bias bearish under PDH. Only trade a sweep of the Asia high into an MSS.', review: 'Took a trade outside the model after the open. Sat on hands for the rest of the session.', mood: ['Impatient'] },
    { date: '2026-12-04', plan: 'London took Asia low. Watching for London low sweep at the open, longs only above 21040.', review: 'Waited for the sweep and the MSS. Entered on the FVG, held to T1.', mood: ['Calm', 'Focused'] },
  ];
}
