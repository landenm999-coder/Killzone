'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import type { Setup, Timeframe } from '@kz/core';
import { ACTIVE_STAGES } from '@kz/core';
import { Button, IconButton, Panel, TabPanel, Tabs, cn, fmtCountdown } from '@/components/ui';
import { useInstrument, useQuote, useSessions, useSettings, useShell, useSnapshot } from '@/components/shell';
import { ModelChart } from '@/features/chart';
import { prefillFromSetup } from '@/features/trades';
import { useLocalStorage } from '@/hooks/useLocalStorage';
import { useIsDesktop } from '@/hooks/useMediaQuery';
import { useNow } from '@/hooks/useNow';
import { AlertsFeed, LevelsPanel, SessionClock, SetupRadar } from './panels';
import { currentSession, nextKillzone, SESSION_SHORT } from './sessions';

type RailTab = 'radar' | 'levels' | 'session' | 'alerts';

export function DeskView() {
  const { symbol, root, setSymbol } = useInstrument();
  const [tf, setTf] = useLocalStorage<Timeframe>('kz-tf', '5m');
  const snapshot = useSnapshot();
  const sessions = useSessions();
  const now = useNow(1000);
  const quote = useQuote(root);
  const desktop = useIsDesktop();
  const params = useSearchParams();
  const router = useRouter();
  const { openLogTrade } = useShell();
  const settings = useSettings();
  const tz = settings?.ui.timezone || 'America/New_York';
  const [focusId, setFocusId] = useState<string | null>(null);
  const [tab, setTab] = useState<RailTab>('radar');
  const [lowerTab, setLowerTab] = useState<'levels' | 'alerts' | 'session'>('levels');

  const setups = useMemo(() => snapshot?.setups ?? [], [snapshot]);
  const activeCount = setups.filter((s) => (ACTIVE_STAGES as readonly string[]).includes(s.stage)).length;

  // ?setup=<id> from alert banner / links
  useEffect(() => {
    const id = params.get('setup');
    if (id) setFocusId(id);
  }, [params]);
  useEffect(() => {
    if (!focusId) return;
    const s = setups.find((x) => x.id === focusId);
    if (s && s.root !== root) setSymbol(s.root);
  }, [focusId, setups, root, setSymbol]);

  const focus = useCallback(
    (s: Setup) => {
      const next = s.id === focusId ? null : s.id;
      setFocusId(next);
      if (s.root !== root) setSymbol(s.root);
      router.replace(next ? `/desk?setup=${encodeURIComponent(next)}` : '/desk', { scroll: false });
      if (!desktop && next) window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [focusId, root, setSymbol, router, desktop],
  );
  const focusById = useCallback(
    (id: string) => {
      const s = setups.find((x) => x.id === id);
      if (s) focus(s);
      else router.push(`/setups/${encodeURIComponent(id)}`);
    },
    [setups, focus, router],
  );

  const focused = setups.find((s) => s.id === focusId) ?? null;
  const price = quote.last?.c ?? null;

  const chart = (
    <ModelChart
      root={root}
      symbol={symbol}
      tf={tf}
      onTfChange={setTf}
      onSymbolChange={setSymbol}
      snapshot={snapshot}
      sessions={sessions}
      focusSetupId={focusId}
      className="h-full"
    />
  );

  const focusBar = focused ? (
    <div className="flex h-9 shrink-0 items-center gap-2 px-3 hairline-t">
      <span className="label-caps">Focused</span>
      <span className="num truncate text-12">
        {focused.root} {focused.direction === 'long' ? 'long' : 'short'} · {focused.stage}
      </span>
      <div className="ml-auto flex items-center gap-1">
        <Button size="sm" variant="ghost" onClick={() => router.push(`/setups/${encodeURIComponent(focused.id)}`)}>
          Details
        </Button>
        <Button size="sm" icon="plus" onClick={() => openLogTrade(prefillFromSetup(focused, tz, symbol))}>
          Log trade
        </Button>
        <IconButton icon="x" size="sm" label="Clear focus" onClick={() => focus(focused)} />
      </div>
    </div>
  ) : null;

  const radar = <SetupRadar setups={setups} loading={!snapshot} now={now} focusId={focusId} onFocus={focus} />;
  const levels = <LevelsPanel snapshot={snapshot} root={root} price={price} />;
  const alerts = <AlertsFeed now={now} setups={setups} onSelectSetup={focusById} />;

  if (desktop) {
    const cur = now ? currentSession(now, sessions) : null;
    const nxt = now ? nextKillzone(now, sessions) : null;
    return (
      <div className="grid h-[calc(100dvh-44px)] min-h-[560px] grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex min-w-0 flex-col">
          <div className="min-h-0 flex-1">{chart}</div>
          {focusBar}
          <div className="flex shrink-0 items-center hairline-t">
            <div className="flex w-36 shrink-0 flex-col justify-center gap-0.5 self-stretch border-r border-line px-3">
              <span className="label-caps">Session</span>
              {cur ? (
                <span className="num truncate text-12">
                  {SESSION_SHORT[cur.name]} <span className="text-muted">{fmtCountdown(cur.end - now)}</span>
                </span>
              ) : nxt ? (
                <span className="num truncate text-12 text-muted">
                  {SESSION_SHORT[nxt.name]} in {fmtCountdown(nxt.start - now)}
                </span>
              ) : (
                <span className="text-12 text-faint">—</span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <SessionClock now={now} sessions={sessions} horizontal />
            </div>
          </div>
        </div>
        <aside className="flex min-h-0 flex-col border-l border-line bg-panel" aria-label="Desk panels">
          <Panel title="Setup radar" meta={snapshot ? `${activeCount} active` : undefined} flush className="min-h-0 flex-[3]" bodyClassName="overflow-y-auto">
            {radar}
          </Panel>
          <div className="flex min-h-0 flex-[2] flex-col border-t border-line">
            <Tabs
              label="Desk panels"
              idBase="desk-lower"
              value={lowerTab}
              onChange={setLowerTab}
              className="shrink-0 px-3"
              items={[
                { value: 'levels', label: 'Levels' },
                { value: 'alerts', label: 'Alerts' },
                { value: 'session', label: 'Session' },
              ]}
            />
            <div className="min-h-0 flex-1 overflow-y-auto">
              <TabPanel idBase="desk-lower" value="levels" active={lowerTab === 'levels'}>
                {levels}
              </TabPanel>
              <TabPanel idBase="desk-lower" value="alerts" active={lowerTab === 'alerts'}>
                {alerts}
              </TabPanel>
              <TabPanel idBase="desk-lower" value="session" active={lowerTab === 'session'}>
                <SessionClock now={now} sessions={sessions} />
              </TabPanel>
            </div>
          </div>
        </aside>
      </div>
    );
  }

  return (
    <div className="flex flex-col">
      <div className={cn('h-[56dvh] min-h-[320px] max-h-[620px]')}>{chart}</div>
      {focusBar}
      <div className="sticky top-11 z-10 border-t border-line bg-bg">
        <Tabs
          label="Desk panels"
          idBase="desk-m"
          value={tab}
          onChange={setTab}
          fill
          items={[
            { value: 'radar', label: 'Radar', count: snapshot ? activeCount : undefined },
            { value: 'levels', label: 'Levels' },
            { value: 'session', label: 'Session' },
            { value: 'alerts', label: 'Alerts' },
          ]}
        />
      </div>
      <TabPanel idBase="desk-m" value="radar" active={tab === 'radar'}>
        {radar}
      </TabPanel>
      <TabPanel idBase="desk-m" value="levels" active={tab === 'levels'}>
        {levels}
      </TabPanel>
      <TabPanel idBase="desk-m" value="session" active={tab === 'session'}>
        <SessionClock now={now} sessions={sessions} />
      </TabPanel>
      <TabPanel idBase="desk-m" value="alerts" active={tab === 'alerts'}>
        {alerts}
      </TabPanel>
    </div>
  );
}
