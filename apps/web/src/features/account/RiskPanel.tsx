'use client';
import type { ReactNode } from 'react';
import type { Account } from '@kz/core';
import { getPreset, PRESET_DISCLAIMER, type RiskReport } from '@kz/broker';
import {
  Badge,
  Button,
  Delta,
  EmptyState,
  Icon,
  Meter,
  Panel,
  Select,
  Stat,
  StatStrip,
  Table,
  Tooltip,
  cn,
  fmtDate,
  fmtMoney,
  fmtPct,
  signTone,
  type Column,
  type Tone,
} from '@/components/ui';
import type { DaySummary } from '@kz/broker';

const STATE: Record<RiskReport['state'], { label: string; tone: Tone }> = {
  ok: { label: 'Within rules', tone: 'muted' },
  warn: { label: 'Warning', tone: 'warn' },
  breach: { label: 'Rule broken', tone: 'bear' },
  failed: { label: 'Failed', tone: 'bear' },
  passed: { label: 'Target met', tone: 'bull' },
};

const DD_MODE: Record<Account['rules']['drawdownMode'], string> = {
  none: 'No drawdown rule',
  static: 'Static',
  'trailing-eod': 'Trailing end-of-day',
  'trailing-intraday': 'Trailing intraday',
};

const usd = (n: number | undefined) => fmtMoney(n, { signed: false });

function RuleRow({ label, help, meter, value, sub, off }: { label: string; help?: string; meter?: ReactNode; value: ReactNode; sub?: ReactNode; off?: boolean }) {
  if (off) return null;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 hairline-b last:shadow-none sm:grid-cols-[148px_minmax(0,1fr)_minmax(150px,auto)]">
      <div className="flex min-w-0 items-center gap-1 text-12 font-medium text-muted">
        {label}
        {help ? (
          <Tooltip wide content={help}>
            <span tabIndex={0} aria-label={`About ${label}`} className="inline-flex cursor-help text-faint">
              <Icon name="info" size={12} />
            </span>
          </Tooltip>
        ) : null}
      </div>
      <div className={cn('order-3 col-span-2 min-w-0 sm:order-none sm:col-span-1', off && 'max-sm:hidden')}>
        {off ? <div className="h-1 rounded-full bg-raised" /> : meter}
      </div>
      <div className="num min-w-0 text-right text-12">
        <div className={cn('truncate', off ? 'text-faint' : 'text-text')}>{value}</div>
        {sub ? <div className="truncate text-11 text-faint">{sub}</div> : null}
      </div>
    </div>
  );
}

export interface RiskPanelProps {
  account: Account;
  accounts: Account[];
  report: RiskReport;
  onSelectAccount: (id: string) => void;
  onEditRules: () => void;
}

export function RiskPanel({ account, accounts, report: r, onSelectAccount, onEditRules }: RiskPanelProps) {
  const rules = account.rules;
  const preset = getPreset(rules.preset);
  const st = STATE[r.state];
  const dailyUsed = rules.dailyLossLimit ? Math.max(0, -r.dayPnl) : 0;
  const untracked = [
    !rules.dailyLossLimit && 'daily loss',
    (!rules.maxDrawdown || rules.drawdownMode === 'none') && 'drawdown',
    !rules.profitTarget && 'profit target',
    !rules.consistencyPct && 'consistency',
    rules.maxContracts === undefined && 'max contracts',
    !rules.flatBy && 'flat-by',
  ].filter(Boolean) as string[];

  return (
    <Panel
      title="Risk"
      meta={preset && preset.id !== 'custom' ? preset.label : undefined}
      flush
      actions={
        <>
          <Badge tone={st.tone} dot={r.state !== 'ok'}>
            {st.label}
          </Badge>
          {accounts.length > 1 ? (
            <Select
              size="sm"
              aria-label="Active account"
              className="w-48"
              value={account.id}
              onChange={onSelectAccount}
              options={accounts.map((a) => ({ value: a.id, label: a.name }))}
            />
          ) : null}
        </>
      }
    >
      <StatStrip className="hairline-b">
        <Stat label="Balance" value={usd(r.equity)} sub={`Start ${usd(r.startBalance)}`} />
        <Stat label="Today" value={fmtMoney(r.dayPnl)} tone={signTone(r.dayPnl)} sub={`${r.tradesToday} trade${r.tradesToday === 1 ? '' : 's'} · ${fmtDate(r.tradingDate)}`} />
        <Stat label="Total P&L" value={fmtMoney(r.totalPnl)} tone={signTone(r.totalPnl)} sub={`${r.days.length} trading day${r.days.length === 1 ? '' : 's'}`} />
        <Stat
          label="Drawdown floor"
          value={r.drawdownFloor !== undefined ? usd(r.drawdownFloor) : '—'}
          sub={r.drawdownRemaining !== undefined ? `${usd(r.drawdownRemaining)} above` : 'No drawdown rule'}
          tone={r.state === 'failed' ? 'bear' : undefined}
        />
      </StatStrip>

      <div className="px-3">
        <RuleRow
          label="Daily loss"
          help="Today's realized P&L plus open P&L against the daily loss limit. Resets at 18:00 ET."
          off={!rules.dailyLossLimit}
          meter={<Meter value={dailyUsed} max={rules.dailyLossLimit} tone="auto-risk" label="Daily loss used" size="md" />}
          value={rules.dailyLossLimit ? `${usd(dailyUsed)} / ${usd(rules.dailyLossLimit)}` : 'Not set'}
          sub={rules.dailyLossLimit ? `${usd(r.dailyLossRemaining)} left` : undefined}
        />
        <RuleRow
          label="Max drawdown"
          help={
            rules.drawdownMode === 'trailing-eod'
              ? 'The floor trails your highest end-of-day balance by the max drawdown, and stops moving once it reaches the lock level.'
              : rules.drawdownMode === 'trailing-intraday'
                ? 'The floor trails your highest balance during the day, including open profit, and stops at the lock level.'
                : 'The floor is fixed at start balance minus max drawdown.'
          }
          off={!rules.maxDrawdown || rules.drawdownMode === 'none'}
          meter={
            <Meter value={(r.drawdownUsed ?? 0) * (rules.maxDrawdown ?? 0)} max={rules.maxDrawdown} tone="auto-risk" label="Drawdown used" size="md" />
          }
          value={rules.maxDrawdown && rules.drawdownMode !== 'none' ? `${usd(r.drawdownRemaining)} room` : 'Not set'}
          sub={
            rules.maxDrawdown && rules.drawdownMode !== 'none'
              ? `${DD_MODE[rules.drawdownMode]} · ${usd(rules.maxDrawdown)}${r.floorLocked ? ' · locked' : rules.drawdownLockAt !== undefined && rules.drawdownMode !== 'static' ? ` · locks at ${usd(account.startBalance + rules.drawdownLockAt - rules.maxDrawdown)}` : ''}`
              : undefined
          }
        />
        <RuleRow
          label="Profit target"
          off={!rules.profitTarget}
          meter={<Meter value={Math.max(0, r.totalPnl)} max={rules.profitTarget} tone={r.passed ? 'bull' : 'text'} label="Progress to target" size="md" />}
          value={rules.profitTarget ? `${usd(Math.max(0, r.totalPnl))} / ${usd(rules.profitTarget)}` : 'Not set'}
          sub={rules.profitTarget ? (r.profitToTarget ? `${usd(r.profitToTarget)} to go` : 'Reached') : undefined}
        />
        <RuleRow
          label="Consistency"
          help={`Best day must be at most ${rules.consistencyPct ?? '—'}% of total profit.`}
          off={!rules.consistencyPct}
          meter={
            <Meter
              value={r.consistencyActual ?? 0}
              max={100}
              tone={r.consistencyOk === false ? 'warn' : 'text'}
              marks={rules.consistencyPct ? [rules.consistencyPct / 100] : undefined}
              label="Best day share of profit"
              size="md"
            />
          }
          value={
            !rules.consistencyPct ? 'Not set' : r.consistencyActual !== undefined ? `Best day ${fmtPct(r.consistencyActual, 0)}` : 'No profit yet'
          }
          sub={
            rules.consistencyPct
              ? r.consistencyNeed
                ? `${usd(r.consistencyNeed)} more on other days`
                : `max ${rules.consistencyPct}%${r.bestDay && r.bestDay.pnl > 0 ? ` · ${fmtDate(r.bestDay.date)}` : ''}`
              : undefined
          }
        />
        <RuleRow
          label="Max contracts"
          help="Peak size held at once today, in minis (10 micros = 1 mini)."
          off={rules.maxContracts === undefined}
          meter={<Meter value={r.maxContractsToday} max={rules.maxContracts} tone="auto-risk" label="Size used" size="md" />}
          value={rules.maxContracts !== undefined ? `${r.maxContractsToday} / ${rules.maxContracts}` : 'Not set'}
          sub={rules.maxContracts !== undefined ? 'peak today' : undefined}
        />
        <RuleRow
          label="Flat by"
          off={!rules.flatBy}
          meter={
            r.flatByMinutesLeft !== undefined ? (
              <Meter value={Math.max(0, 60 - Math.max(0, r.flatByMinutesLeft))} max={60} tone={r.flatByMinutesLeft <= 15 ? 'warn' : 'text'} label="Last hour before flat-by" size="md" />
            ) : (
              <div className="h-1.5 rounded-full bg-raised" />
            )
          }
          value={rules.flatBy ? `${rules.flatBy} ET` : 'Not set'}
          sub={
            rules.flatBy
              ? r.flatByMinutesLeft === undefined
                ? 'market closed'
                : r.flatByMinutesLeft > 0
                  ? `${Math.floor(r.flatByMinutesLeft / 60)}h ${String(r.flatByMinutesLeft % 60).padStart(2, '0')}m left`
                  : 'past flat-by'
              : undefined
          }
        />
      </div>

      <Breaches report={r} />

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 hairline-t">
        <div className="min-w-0 flex-1 text-11 text-faint">
          {untracked.length ? <p className="text-muted">Not tracked: {untracked.join(' · ')}</p> : null}
          <p>
            {rules.preset !== 'paper' && rules.preset !== 'custom' ? `${PRESET_DISCLAIMER} ` : ''}
            From journal trades; open P&L counts once a broker is connected.
          </p>
        </div>
        <Button size="sm" variant="ghost" icon="edit" onClick={onEditRules}>
          Edit rules
        </Button>
      </div>

      <RecentDays days={r.days} hasFloor={r.drawdownFloor !== undefined} />
    </Panel>
  );
}

function Breaches({ report }: { report: RiskReport }) {
  if (!report.breaches.length) return null;
  return (
    <ul className="flex flex-col hairline-t" aria-label="Rule warnings">
      {report.breaches.map((b, i) => (
        <li key={`${b.rule}-${i}`} className="flex items-start gap-2 px-3 py-1.5 text-12">
          <Icon name="alert" size={14} className={cn('mt-px shrink-0', b.severity === 'breach' ? 'text-bear' : 'text-warn')} />
          <span className={cn('min-w-0 flex-1', b.severity === 'breach' ? 'text-text' : 'text-muted')}>{b.message}</span>
          <span className={cn('label-caps shrink-0', b.severity === 'breach' ? 'text-bear' : 'text-warn')}>
            {b.severity === 'breach' ? 'Breach' : 'Warn'}
          </span>
        </li>
      ))}
    </ul>
  );
}

function RecentDays({ days, hasFloor }: { days: DaySummary[]; hasFloor: boolean }) {
  const rows = [...days].reverse().slice(0, 10);
  const columns: Column<DaySummary>[] = [
    { key: 'date', header: 'Day', cell: (d) => <span className="num">{fmtDate(d.date)}</span> },
    { key: 'trades', header: 'Trades', numeric: true, cell: (d) => d.trades, hideBelow: 'sm' },
    { key: 'pnl', header: 'P&L', numeric: true, cell: (d) => <Delta value={d.pnl} unit="money" /> },
    { key: 'bal', header: 'Close', numeric: true, cell: (d) => fmtMoney(d.endBalance, { signed: false }) },
    ...(hasFloor
      ? [{ key: 'floor', header: 'Floor', numeric: true, hideBelow: 'sm', cell: (d: DaySummary) => fmtMoney(d.floor, { signed: false }) } as Column<DaySummary>]
      : []),
    {
      key: 'flags',
      header: 'Flags',
      cell: (d) => (
        <span className="flex gap-1">
          {d.dailyLossHit ? <Badge tone="bear">DLL</Badge> : null}
          {d.lateExit ? <Badge tone="warn">Late</Badge> : null}
          {!d.closed ? <Badge tone="muted">Open</Badge> : null}
        </span>
      ),
    },
  ];
  return (
    <div className="hairline-t">
      <div className="flex h-8 items-center px-3">
        <span className="label-caps">Recent days</span>
      </div>
      {rows.length ? (
        <div className="overflow-x-auto">
          <Table columns={columns} rows={rows} rowKey={(d) => d.date} density="compact" />
        </div>
      ) : (
        <EmptyState compact title="No trades on this account yet." body="Days appear here as you log trades. Risk uses each day's closing balance." />
      )}
    </div>
  );
}
