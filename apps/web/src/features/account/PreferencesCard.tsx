'use client';
import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import type { Root, UserSettings } from '@kz/core';
import { isDemo } from '@/lib/api';
import { useTheme, type ThemePref } from '@/hooks/useTheme';
import { Button, Field, Icon, Panel, Segmented, Select, toast } from '@/components/ui';

const TIMEZONES = [
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Phoenix',
  'America/Los_Angeles',
  'Europe/London',
  'UTC',
];

export function AppearanceCard({ ui, onChange }: { ui: UserSettings['ui']; onChange: (ui: UserSettings['ui']) => void }) {
  const { theme, setTheme } = useTheme();
  const zones = TIMEZONES.includes(ui.timezone) ? TIMEZONES : [ui.timezone, ...TIMEZONES];
  return (
    <Panel title="Appearance" bodyClassName="flex flex-col gap-3">
      <Field label="Theme" inline>
        {() => (
          <Segmented<ThemePref>
            label="Theme"
            size="sm"
            block
            value={theme}
            onChange={(t) => {
              setTheme(t);
              onChange({ ...ui, theme: t });
            }}
            options={[
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
              { value: 'system', label: 'System' },
            ]}
          />
        )}
      </Field>
      <Field label="Default instrument" inline>
        {() => (
          <Segmented<Root>
            label="Default instrument"
            size="sm"
            mono
            block
            value={ui.defaultRoot}
            onChange={(defaultRoot) => onChange({ ...ui, defaultRoot })}
            options={[
              { value: 'NQ', label: 'NQ' },
              { value: 'ES', label: 'ES' },
            ]}
          />
        )}
      </Field>
      <SettingRow label="Journal timezone" hint="Trade times you log are in this zone. Market times always show in ET." htmlFor="kz-tz">
        <Select id="kz-tz" size="sm" className="w-44" value={ui.timezone} onChange={(timezone) => onChange({ ...ui, timezone })} options={zones.map((z) => ({ value: z, label: z.replace('_', ' ') }))} />
      </SettingRow>
    </Panel>
  );
}

/** Label + hint on the left, control on the right. */
export function SettingRow({ label, hint, htmlFor, children }: { label: ReactNode; hint?: ReactNode; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="block text-12 font-medium text-muted">
          {label}
        </label>
        {hint ? <p className="text-11 text-faint">{hint}</p> : null}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function DataSessionCard() {
  const demo = isDemo();
  const [signingOut, setSigningOut] = useState(false);
  const signOut = async () => {
    setSigningOut(true);
    try {
      const { supabaseBrowser } = await import('@/lib/supabase/browser');
      await supabaseBrowser().auth.signOut();
      window.location.assign('/');
    } catch (e) {
      toast({ title: 'Couldn’t sign out', body: e instanceof Error ? e.message : undefined, tone: 'bear' });
      setSigningOut(false);
    }
  };
  return (
    <Panel title="Data" flush>
      <ul className="flex flex-col">
        <li>
          <Link href="/trades?import=1" className="flex items-center gap-2 px-3 py-2 hairline-b hover:bg-hover">
            <Icon name="upload" size={14} className="text-faint" />
            <span className="min-w-0 flex-1">
              <span className="block text-13">Import trades</span>
              <span className="block text-12 text-muted">TradingView paper history or a Killzone CSV</span>
            </span>
            <Icon name="chevron-right" size={14} className="text-faint" />
          </Link>
        </li>
        <li>
          <Link href="/trades?export=1" className="flex items-center gap-2 px-3 py-2 hairline-b hover:bg-hover">
            <Icon name="download" size={14} className="text-faint" />
            <span className="min-w-0 flex-1">
              <span className="block text-13">Export journal</span>
              <span className="block text-12 text-muted">All trades as CSV, same format as the old journal</span>
            </span>
            <Icon name="chevron-right" size={14} className="text-faint" />
          </Link>
        </li>
      </ul>
      <div className="flex items-center gap-2 px-3 py-2.5">
        {demo ? (
          <p className="text-12 text-muted">Demo mode: data stays in this browser. Connect Supabase to sync across devices.</p>
        ) : (
          <>
            <p className="min-w-0 flex-1 text-12 text-muted">Signed in. Data syncs across your devices.</p>
            <Button size="sm" variant="danger" onClick={signOut} loading={signingOut}>
              Sign out
            </Button>
          </>
        )}
      </div>
    </Panel>
  );
}
