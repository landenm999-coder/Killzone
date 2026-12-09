/**
 * Prop-firm account presets.
 *
 * PRESET VALUES AS OF WRITING (Dec 2026, from the author's knowledge of the firms'
 * public rule pages; the build machine had no network). VERIFY WITH YOUR FIRM.
 * Firms change rules often (contract limits, consistency, daily loss, scaling plans).
 * Every number lives in this one file so a rule change is a one-line edit.
 *
 * Conventions (match RiskRules in @kz/core):
 * - dollars are positive numbers
 * - drawdownLockAt: the trailing floor stops moving once the high-water balance reaches
 *   startBalance + drawdownLockAt (so the floor locks at start + lockAt − maxDrawdown)
 * - maxContracts is in mini-equivalents (10 micros = 1 mini)
 * - flatBy is "HH:MM" America/New_York
 */
import type { AccountKind, RiskRules } from '@kz/core';

export interface RiskPreset {
  id: string;
  firm: string;
  label: string;
  kind: AccountKind;
  startBalance: number;
  rules: RiskRules;
  /** Short plain-language notes shown under the preset in the UI. */
  notes: string[];
  /** Firm page to check the numbers against. */
  sourceUrl?: string;
  /** Platforms the firm offers that expose an API this app can plug into. */
  apiPlatforms: ('projectx' | 'tradovate' | 'rithmic')[];
}

export const PRESET_DISCLAIMER = 'Preset values as of writing — verify with your firm.';
export const PRESETS_AS_OF = '2026-12';

export const RISK_PRESETS: RiskPreset[] = [
  {
    id: 'paper',
    firm: 'Paper',
    label: 'Paper (no rules)',
    kind: 'paper',
    startBalance: 50_000,
    rules: { preset: 'paper', drawdownMode: 'none' },
    notes: ['Journal-only account. Add a daily loss limit to practise the discipline.'],
    apiPlatforms: [],
  },
  {
    id: 'topstep-50k',
    firm: 'Topstep',
    label: 'Topstep 50K Combine',
    kind: 'evaluation',
    startBalance: 50_000,
    rules: {
      preset: 'topstep-50k',
      profitTarget: 3_000,
      maxDrawdown: 2_000, // Maximum Loss Limit
      drawdownMode: 'trailing-eod',
      drawdownLockAt: 2_000, // MLL stops trailing at the starting balance
      dailyLossLimit: 1_000, // TODO(verify): Topstep has made the DLL optional/removed it on some account types
      consistencyPct: 50, // best day < 50% of total profit
      maxContracts: 5,
      flatBy: '16:10', // 3:10 PM CT
    },
    notes: [
      'Maximum Loss Limit trails end-of-day balance and stops at the starting balance.',
      'Best day must be under 50% of total profit to pass.',
      'Flat by 3:10 PM CT. 5 minis or 50 micros.',
    ],
    sourceUrl: 'https://help.topstep.com',
    apiPlatforms: ['projectx', 'tradovate', 'rithmic'],
  },
  {
    id: 'topstep-100k',
    firm: 'Topstep',
    label: 'Topstep 100K Combine',
    kind: 'evaluation',
    startBalance: 100_000,
    rules: {
      preset: 'topstep-100k',
      profitTarget: 6_000,
      maxDrawdown: 3_000,
      drawdownMode: 'trailing-eod',
      drawdownLockAt: 3_000,
      dailyLossLimit: 2_000, // TODO(verify)
      consistencyPct: 50,
      maxContracts: 10,
      flatBy: '16:10',
    },
    notes: ['MLL trails end-of-day balance, locks at start.', 'Best day under 50% of total profit.', '10 minis.'],
    sourceUrl: 'https://help.topstep.com',
    apiPlatforms: ['projectx', 'tradovate', 'rithmic'],
  },
  {
    id: 'topstep-150k',
    firm: 'Topstep',
    label: 'Topstep 150K Combine',
    kind: 'evaluation',
    startBalance: 150_000,
    rules: {
      preset: 'topstep-150k',
      profitTarget: 9_000,
      maxDrawdown: 4_500,
      drawdownMode: 'trailing-eod',
      drawdownLockAt: 4_500,
      dailyLossLimit: 3_000, // TODO(verify)
      consistencyPct: 50,
      maxContracts: 15,
      flatBy: '16:10',
    },
    notes: ['MLL trails end-of-day balance, locks at start.', 'Best day under 50% of total profit.', '15 minis.'],
    sourceUrl: 'https://help.topstep.com',
    apiPlatforms: ['projectx', 'tradovate', 'rithmic'],
  },
  {
    id: 'topstep-xfa-50k',
    firm: 'Topstep',
    label: 'Topstep 50K Express Funded',
    kind: 'funded',
    startBalance: 50_000,
    rules: {
      preset: 'topstep-xfa-50k',
      maxDrawdown: 2_000,
      drawdownMode: 'trailing-eod',
      drawdownLockAt: 2_000,
      dailyLossLimit: 1_000, // TODO(verify)
      maxContracts: 5, // TODO(verify): scaling plan starts lower until profit buffer builds
      flatBy: '16:10',
    },
    notes: [
      'Topstep shows XFA balances starting at $0; here the start is shown as 50,000 so the floor math matches the Combine.',
      'Scaling plan limits size until you build a buffer — set Max contracts to your current tier.',
    ],
    sourceUrl: 'https://help.topstep.com',
    apiPlatforms: ['projectx'],
  },
  {
    id: 'apex-50k',
    firm: 'Apex Trader Funding',
    label: 'Apex 50K Evaluation',
    kind: 'evaluation',
    startBalance: 50_000,
    rules: {
      preset: 'apex-50k',
      profitTarget: 3_000,
      maxDrawdown: 2_500, // trailing threshold
      drawdownMode: 'trailing-intraday', // trails unrealized peak equity
      drawdownLockAt: 2_600, // stops trailing at start + 100
      maxContracts: 10, // TODO(verify): 10 minis / 100 micros
      flatBy: '16:59',
    },
    notes: [
      'Trailing threshold follows peak equity intraday, including open profit, until it reaches start + $100.',
      'No daily loss limit on the evaluation.',
      'Flat by 4:59 PM ET.',
    ],
    sourceUrl: 'https://apextraderfunding.com',
    apiPlatforms: ['tradovate', 'rithmic'], // TODO(verify): Apex added WealthCharts/other platforms; API access policy varies
  },
  {
    id: 'apex-100k',
    firm: 'Apex Trader Funding',
    label: 'Apex 100K Evaluation',
    kind: 'evaluation',
    startBalance: 100_000,
    rules: {
      preset: 'apex-100k',
      profitTarget: 6_000,
      maxDrawdown: 3_000,
      drawdownMode: 'trailing-intraday',
      drawdownLockAt: 3_100,
      maxContracts: 14, // TODO(verify)
      flatBy: '16:59',
    },
    notes: ['Trailing threshold follows intraday peak equity until start + $100.', 'No daily loss limit on the evaluation.'],
    sourceUrl: 'https://apextraderfunding.com',
    apiPlatforms: ['tradovate', 'rithmic'],
  },
  {
    id: 'apex-50k-pa',
    firm: 'Apex Trader Funding',
    label: 'Apex 50K Performance Account',
    kind: 'funded',
    startBalance: 50_000,
    rules: {
      preset: 'apex-50k-pa',
      maxDrawdown: 2_500,
      drawdownMode: 'trailing-intraday',
      drawdownLockAt: 2_600,
      consistencyPct: 30, // TODO(verify): 30% rule for payouts
      maxContracts: 5, // TODO(verify): half size until the threshold stops trailing
      flatBy: '16:59',
    },
    notes: [
      'Best day must stay under 30% of profit since the last payout to request one.',
      'Half contract size until the trailing threshold stops trailing.',
    ],
    sourceUrl: 'https://apextraderfunding.com',
    apiPlatforms: ['tradovate', 'rithmic'],
  },
  {
    id: 'custom',
    firm: 'Custom',
    label: 'Custom',
    kind: 'evaluation',
    startBalance: 50_000,
    rules: {
      preset: 'custom',
      profitTarget: 3_000,
      maxDrawdown: 2_000,
      drawdownMode: 'trailing-eod',
      drawdownLockAt: 2_000,
      dailyLossLimit: 1_000,
      maxContracts: 5,
      flatBy: '16:00',
    },
    notes: ['Start from these numbers and edit every field to match your firm.'],
    apiPlatforms: [],
  },
];

export function getPreset(id: string | undefined): RiskPreset | undefined {
  return RISK_PRESETS.find((p) => p.id === id);
}

/** Copy of a preset's rules (never share the object). */
export function rulesFromPreset(id: string): RiskRules {
  const p = getPreset(id) ?? getPreset('custom')!;
  return { ...p.rules };
}
