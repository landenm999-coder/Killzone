'use client';
import { useMemo, useState } from 'react';
import type { Account } from '@kz/core';
import { deleteAccount, saveAccount } from '@/lib/api';
import { Button, ErrorState, Panel, Skeleton, StatStrip, toast } from '@/components/ui';
import { AccountDialog } from './AccountDialog';
import { AccountsPanel } from './AccountsPanel';
import { BrokerCard } from './BrokerCard';
import { DataSourcesCard } from './DataSourcesCard';
import { NotificationsCard } from './NotificationsCard';
import { PageHeader } from '@/components/shell';
import { refreshAccountData } from '@/components/shell/runtime';
import { AppearanceCard, DataSessionCard } from './PreferencesCard';
import { RiskPanel } from './RiskPanel';
import { defaultAccountId, useAccountsAndTrades, useRisk, useRiskClock } from './useRisk';
import { useSettings } from './useSettings';

export function AccountPage() {
  const { settings, error: sErr, reload: reloadSettings, patch } = useSettings();
  const { accounts, setAccounts, trades, error: dErr, reload } = useAccountsAndTrades();
  const now = useRiskClock();
  const [editing, setEditing] = useState<Account | null | 'new'>(null);

  const activeId = accounts && settings ? defaultAccountId(accounts, settings) : undefined;
  const active = accounts?.find((a) => a.id === activeId);
  const risk = useRisk(active, accounts ?? [], trades, settings, now);

  const error = sErr ?? dErr;
  const ready = settings && accounts && trades && now;

  const onSaveAccount = async (a: Account) => {
    try {
      const saved = await saveAccount(a);
      void refreshAccountData();
      setAccounts((xs) => {
        const list = xs ?? [];
        return list.some((x) => x.id === saved.id) ? list.map((x) => (x.id === saved.id ? saved : x)) : [...list, saved];
      });
      toast({ title: a.id ? 'Account saved' : `${saved.name} added`, body: a.id ? undefined : 'Make it active to see its risk meters.' });
    } catch (e) {
      toast({ title: 'Couldn’t save account', body: e instanceof Error ? e.message : undefined, tone: 'bear' });
      throw e;
    }
  };

  const onDelete = async (a: Account) => {
    if (!accounts || accounts.length <= 1) return;
    const prev = accounts;
    setAccounts(accounts.filter((x) => x.id !== a.id));
    try {
      await deleteAccount(a.id);
      void refreshAccountData();
      if (settings?.activeAccountId === a.id) await patch({ activeAccountId: prev.find((x) => x.id !== a.id)?.id }, { quiet: true });
      toast({
        title: `${a.name} deleted`,
        body: 'Its trades stay in the journal.',
        action: {
          label: 'Undo',
          onClick: () => {
            void saveAccount(a).then((saved) => setAccounts((xs) => [...(xs ?? []), saved]));
          },
        },
      });
    } catch (e) {
      setAccounts(prev);
      toast({ title: 'Couldn’t delete account', body: e instanceof Error ? e.message : undefined, tone: 'bear' });
    }
  };

  const activate = (a: Account) => {
    if (a.id === activeId) return;
    void patch({ activeAccountId: a.id });
  };

  const dialogInitial = useMemo(() => (editing === 'new' ? null : editing), [editing]);

  return (
    <div className="flex min-h-full flex-col">
      <PageHeader
        title="Account"
        meta={active ? active.name : undefined}
        actions={
          <Button size="sm" icon="plus" onClick={() => setEditing('new')} disabled={!ready}>
            <span className="max-sm:hidden">Add account</span>
            <span className="sm:hidden">Add</span>
          </Button>
        }
      />
      {error ? (
        <ErrorState
          title="Couldn’t load your account"
          error={error}
          onRetry={() => {
            void reloadSettings();
            void reload();
          }}
        />
      ) : !ready ? (
        <LoadingLayout />
      ) : (
        <div className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_400px]">
          <div className="flex min-w-0 flex-col lg:border-r lg:border-line">
            {active && risk ? (
              <RiskPanel
                account={active}
                accounts={accounts}
                report={risk.report}
                onSelectAccount={(id) => void patch({ activeAccountId: id })}
                onEditRules={() => setEditing(active)}
              />
            ) : null}
            <div className="border-t border-line">
              <AccountsPanel
                accounts={accounts}
                trades={trades}
                activeId={activeId}
                onAdd={() => setEditing('new')}
                onEdit={(a) => setEditing(a)}
                onDelete={(a) => void onDelete(a)}
                onActivate={activate}
              />
            </div>
            <div className="border-t border-line">
              <DataSourcesCard settings={settings} now={now} onSaveKey={(finnhubKey) => patch({ data: { ...settings.data, finnhubKey: finnhubKey || undefined } })} />
            </div>
          </div>
          <div className="flex min-w-0 flex-col divide-y divide-line max-lg:border-t max-lg:border-line">
            <BrokerCard orderEntry={settings.ui.orderEntry} />
            <NotificationsCard value={settings.notifications} onChange={(notifications) => void patch({ notifications })} />
            <AppearanceCard ui={settings.ui} onChange={(ui) => void patch({ ui })} />
            <DataSessionCard />
          </div>
        </div>
      )}
      <AccountDialog open={editing !== null} initial={dialogInitial} onClose={() => setEditing(null)} onSave={onSaveAccount} />
    </div>
  );
}

function LoadingLayout() {
  return (
    <div className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_400px]" aria-busy>
      <div className="lg:border-r lg:border-line">
        <Panel title="Risk" flush>
          <StatStrip className="hairline-b">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex flex-col gap-1.5">
                <Skeleton className="h-2.5 w-16" />
                <Skeleton className="h-5 w-24" />
              </div>
            ))}
          </StatStrip>
          <div className="flex flex-col gap-4 p-3">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-3 w-full" />
            ))}
          </div>
        </Panel>
      </div>
      <div className="p-3">
        <Skeleton lines={8} />
      </div>
    </div>
  );
}
