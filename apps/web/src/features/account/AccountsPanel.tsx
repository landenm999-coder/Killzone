'use client';
import type { Account, Trade } from '@kz/core';
import { getPreset, tradePnl } from '@kz/broker';
import { Badge, Button, IconButton, Menu, Panel, Table, fmtMoney, type Column } from '@/components/ui';

export interface AccountsPanelProps {
  accounts: Account[];
  trades: Trade[];
  activeId: string | undefined;
  onAdd: () => void;
  onEdit: (a: Account) => void;
  onDelete: (a: Account) => void;
  onActivate: (a: Account) => void;
}

const KIND_LABEL: Record<Account['kind'], string> = { paper: 'Paper', evaluation: 'Evaluation', funded: 'Funded' };

export function AccountsPanel({ accounts, trades, activeId, onAdd, onEdit, onDelete, onActivate }: AccountsPanelProps) {
  const balance = (a: Account) =>
    a.startBalance + trades.filter((t) => (t.accountId ? t.accountId === a.id : a.id === activeId)).reduce((s, t) => s + tradePnl(t), 0);

  const columns: Column<Account>[] = [
    {
      key: 'name',
      header: 'Account',
      cell: (a) => (
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium">{a.name}</span>
          {a.id === activeId ? (
            <Badge tone="accent" className="max-sm:hidden">
              Active
            </Badge>
          ) : null}
        </span>
      ),
    },
    { key: 'kind', header: 'Kind', cell: (a) => <span className="text-muted">{KIND_LABEL[a.kind]}</span>, hideBelow: 'sm' },
    { key: 'preset', header: 'Rules', cell: (a) => <span className="text-muted">{getPreset(a.rules.preset)?.label ?? 'Custom'}</span>, hideBelow: 'md' },
    { key: 'broker', header: 'Broker', cell: (a) => <span className="text-muted">{a.broker === 'none' || a.broker === 'paper' ? 'Journal' : a.broker}</span>, hideBelow: 'md' },
    { key: 'bal', header: 'Balance', numeric: true, cell: (a) => fmtMoney(balance(a), { signed: false }) },
    {
      key: 'actions',
      header: <span className="sr-only">Actions</span>,
      width: 40,
      align: 'right',
      cell: (a) => (
        <span onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <Menu
            align="end"
            trigger={(props) => <IconButton {...props} size="sm" icon="more" label={`Actions for ${a.name}`} />}
            items={[
              { label: 'Make active', onSelect: () => onActivate(a), disabled: a.id === activeId },
              { label: 'Edit rules', onSelect: () => onEdit(a) },
              { kind: 'separator' },
              { label: 'Delete', danger: true, onSelect: () => onDelete(a), disabled: accounts.length <= 1 },
            ]}
          />
        </span>
      ),
    },
  ];

  return (
    <Panel
      title="Accounts"
      meta={accounts.length}
      flush
      actions={
        <Button size="sm" icon="plus" onClick={onAdd}>
          Add account
        </Button>
      }
    >
      <div className="overflow-x-auto">
        <Table columns={columns} rows={accounts} rowKey={(a) => a.id} onRowClick={onActivate} selectedKey={activeId} />
      </div>
      <p className="px-3 py-2 text-11 text-faint hairline-t">
        Trades without an account count toward the active account. Paper an evaluation's rules before you pay for it.
      </p>
    </Panel>
  );
}
