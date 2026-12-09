'use client';
import { useEffect, useState, type ReactNode } from 'react';
import {
  Badge,
  Button,
  Checkbox,
  Chip,
  Delta,
  Dialog,
  Drawer,
  EmptyState,
  ErrorState,
  Field,
  Icon,
  IconButton,
  iconNames,
  Input,
  Kbd,
  Menu,
  Meter,
  Panel,
  Price,
  QualityBadge,
  Segmented,
  Select,
  Skeleton,
  Stat,
  StatStrip,
  Switch,
  Table,
  TabPanel,
  Tabs,
  Textarea,
  toast,
  Tooltip,
  fmtMoney,
  fmtTime,
  type Column,
} from '@/components/ui';
import { useTheme } from '@/hooks/useTheme';

interface Row {
  id: string;
  t: number;
  sym: string;
  side: 'Long' | 'Short';
  entry: number;
  exit: number;
  pnl: number;
  r: number;
}

const T0 = Date.UTC(2026, 11, 8, 14, 31);
const rows: Row[] = [
  { id: 'a', t: T0, sym: 'NQ', side: 'Long', entry: 21342.25, exit: 21388.5, pnl: 1850, r: 2.4 },
  { id: 'b', t: T0 + 38 * 60e3, sym: 'MNQ', side: 'Short', entry: 21401.0, exit: 21412.75, pnl: -47, r: -1 },
  { id: 'c', t: T0 + 71 * 60e3, sym: 'ES', side: 'Long', entry: 6052.5, exit: 6061.25, pnl: 437.5, r: 1.8 },
  { id: 'd', t: T0 + 96 * 60e3, sym: 'MES', side: 'Short', entry: 6064.0, exit: 6064.0, pnl: -2.5, r: 0 },
];

const cols: Column<Row>[] = [
  { key: 't', header: 'Time', cell: (r) => <span className="num text-muted">{fmtTime(r.t)}</span>, sortValue: (r) => r.t, width: 72 },
  { key: 'sym', header: 'Symbol', cell: (r) => <span className="num font-medium">{r.sym}</span>, sortValue: (r) => r.sym },
  {
    key: 'side',
    header: 'Side',
    cell: (r) => (
      <Badge mono tone={r.side === 'Long' ? 'bull' : 'bear'}>
        {r.side}
      </Badge>
    ),
  },
  { key: 'entry', header: 'Entry', numeric: true, cell: (r) => r.entry.toFixed(2), sortValue: (r) => r.entry, hideBelow: 'sm' },
  { key: 'exit', header: 'Exit', numeric: true, cell: (r) => r.exit.toFixed(2), sortValue: (r) => r.exit, hideBelow: 'sm' },
  { key: 'r', header: 'R', numeric: true, cell: (r) => <Delta value={r.r} unit="r" />, sortValue: (r) => r.r },
  { key: 'pnl', header: 'P&L', numeric: true, cell: (r) => <Delta value={r.pnl} unit="money" />, sortValue: (r) => r.pnl },
];

function Section({ title, children, note }: { title: string; children: ReactNode; note?: string }) {
  return (
    <section className="grid gap-3 border-b border-line px-4 py-5 lg:grid-cols-[180px_1fr] lg:px-6">
      <div>
        <h2 className="text-13 font-semibold">{title}</h2>
        {note ? <p className="mt-0.5 text-12 text-muted">{note}</p> : null}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

const swatches = ['bg', 'panel', 'raised', 'line', 'line-strong', 'text', 'muted', 'faint', 'bull', 'bear', 'accent', 'warn'] as const;

export function Kit() {
  const { theme, setTheme } = useTheme();
  const [tf, setTf] = useState<'1m' | '5m' | '15m' | '1h'>('5m');
  const [root, setRoot] = useState<'NQ' | 'ES'>('NQ');
  const [tab, setTab] = useState<'radar' | 'levels' | 'clock' | 'alerts'>('radar');
  const [sw, setSw] = useState(true);
  const [ck, setCk] = useState(false);
  const [chips, setChips] = useState<string[]>(['Chased entry']);
  const [dlg, setDlg] = useState(false);
  const [drw, setDrw] = useState(false);
  const [px, setPx] = useState(21342.25);
  const [sel, setSel] = useState('NQ');

  useEffect(() => {
    const h = setInterval(() => setPx((p) => +(p + (Math.random() > 0.5 ? 0.25 : -0.25) * Math.ceil(Math.random() * 4)).toFixed(2)), 1200);
    return () => clearInterval(h);
  }, []);

  return (
    <div className="min-h-full">
      <header className="flex h-12 items-center gap-3 border-b border-line px-4 lg:px-6">
        <h1 className="text-15 font-semibold">UI kit</h1>
        <span className="text-12 text-muted">Every primitive in @/components/ui. Dev only.</span>
        <div className="ml-auto">
          <Segmented
            label="Theme"
            size="sm"
            value={theme}
            onChange={setTheme}
            options={[
              { value: 'dark', label: 'Dark' },
              { value: 'light', label: 'Light' },
              { value: 'system', label: 'System' },
            ]}
          />
        </div>
      </header>

      <Section title="Tokens" note="Only these colours exist.">
        <div className="grid grid-cols-3 gap-px overflow-hidden rounded-panel border border-line bg-line sm:grid-cols-6">
          {swatches.map((s) => (
            <div key={s} className="flex flex-col gap-1.5 bg-bg p-2">
              <span className="h-8 rounded-[3px] border border-line" style={{ background: `var(--${s})` }} />
              <span className="num text-11 text-muted">--{s}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Type" note="Plex Sans UI, Plex Mono numbers.">
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline gap-4">
            <span className="text-28 font-medium">Desk</span>
            <span className="num text-28 font-medium">21,342.25</span>
          </div>
          <div className="flex items-baseline gap-4">
            <span className="text-20 font-medium">Setup radar</span>
            <span className="num text-20">+$1,850</span>
          </div>
          <p className="text-15">NY AM killzone opens in 12:09</p>
          <p className="text-13">Asia high swept at 03:14, MSS with displacement, armed at the FVG.</p>
          <p className="text-12 text-muted">Secondary text — 12px muted</p>
          <p className="label-caps">Label caps — 11px</p>
        </div>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="primary" icon="plus" shortcut="N">
            Log trade
          </Button>
          <Button>Secondary</Button>
          <Button variant="ghost" icon="filter">
            Filter
          </Button>
          <Button variant="danger" icon="trash">
            Delete
          </Button>
          <Button loading>Saving</Button>
          <Button disabled>Disabled</Button>
          <Button size="sm">Small</Button>
          <Button size="lg" variant="primary">
            Large
          </Button>
          <span className="mx-2 h-5 w-px bg-line" />
          <IconButton icon="bell" label="Alerts" badge={3} />
          <IconButton icon="crosshair" label="Crosshair" active />
          <IconButton icon="layers" label="Overlays" variant="secondary" />
          <IconButton icon="more" label="More" size="sm" />
        </div>
      </Section>

      <Section title="Inputs">
        <div className="grid max-w-2xl gap-3 sm:grid-cols-3">
          <Field label="Entry" hint="Points">
            {(id) => <Input id={id} type="number" defaultValue="21342.25" />}
          </Field>
          <Field label="Stop" error="Stop must be below entry for a long">
            {(id) => <Input id={id} type="number" defaultValue="21360.00" invalid />}
          </Field>
          <Field label="Symbol">
            {(id) => (
              <Select
                id={id}
                value={sel}
                onChange={setSel}
                options={[
                  { value: 'NQ', label: 'NQ' },
                  { value: 'MNQ', label: 'MNQ' },
                  { value: 'ES', label: 'ES' },
                  { value: 'MES', label: 'MES' },
                ]}
              />
            )}
          </Field>
          <Field label="Search">{(id) => <Input id={id} icon="search" placeholder="Setup, symbol, note" />}</Field>
          <Field label="Fees">{(id) => <Input id={id} type="number" suffix="$" defaultValue="4.12" />}</Field>
          <Field label="Small">{(id) => <Input id={id} size="sm" placeholder="sm" />}</Field>
          <div className="sm:col-span-3">
            <Field label="Review">{(id) => <Textarea id={id} rows={2} placeholder="What did you do well, what will you change" />}</Field>
          </div>
          <div className="flex flex-wrap items-center gap-4 sm:col-span-3">
            <Switch checked={sw} onChange={setSw} label="Sound on alerts" />
            <Checkbox checked={ck} onChange={setCk} label="Only killzone setups" />
          </div>
          <div className="flex flex-wrap gap-1.5 sm:col-span-3">
            {['Chased entry', 'Moved stop', 'Outside killzone', 'Oversized', 'No sweep'].map((m) => (
              <Chip
                key={m}
                tone="bear"
                selected={chips.includes(m)}
                onChange={(on) => setChips((c) => (on ? [...c, m] : c.filter((x) => x !== m)))}
              >
                {m}
              </Chip>
            ))}
          </div>
        </div>
      </Section>

      <Section title="Segmented / Tabs">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <Segmented
              label="Timeframe"
              mono
              value={tf}
              onChange={setTf}
              options={[
                { value: '1m', label: '1m' },
                { value: '5m', label: '5m' },
                { value: '15m', label: '15m' },
                { value: '1h', label: '1h' },
              ]}
            />
            <Segmented
              label="Instrument"
              mono
              size="sm"
              value={root}
              onChange={setRoot}
              options={[
                { value: 'NQ', label: 'NQ' },
                { value: 'ES', label: 'ES' },
              ]}
            />
          </div>
          <div className="max-w-md">
            <Tabs
              label="Rail"
              idBase="kit-tabs"
              value={tab}
              onChange={setTab}
              items={[
                { value: 'radar', label: 'Radar', count: 3 },
                { value: 'levels', label: 'Levels', count: 12 },
                { value: 'clock', label: 'Session' },
                { value: 'alerts', label: 'Alerts', count: 5 },
              ]}
            />
            <TabPanel idBase="kit-tabs" value={tab} active className="py-3 text-12 text-muted">
              Panel for “{tab}”.
            </TabPanel>
          </div>
        </div>
      </Section>

      <Section title="Badges">
        <div className="flex flex-wrap items-center gap-2">
          <QualityBadge quality="realtime" />
          <QualityBadge quality="synthetic" />
          <QualityBadge quality="delayed" />
          <QualityBadge quality="replay" />
          <QualityBadge quality="synthetic" compact />
          <span className="mx-1 h-5 w-px bg-line" />
          <Badge mono tone="bull">
            Long
          </Badge>
          <Badge mono tone="bear">
            Short
          </Badge>
          <Badge tone="neutral" dot>
            Armed
          </Badge>
          <Badge tone="warn" dot="pulse">
            Triggered
          </Badge>
          <Badge>Expired</Badge>
          <Badge mono>PDH</Badge>
          <Badge tone="accent">Selected</Badge>
          <span className="mx-1 h-5 w-px bg-line" />
          <Kbd>G</Kbd>
          <Kbd>D</Kbd>
          <Kbd>/</Kbd>
        </div>
      </Section>

      <Section title="Numbers">
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline gap-6">
            <Price value={px} size={28} />
            <Price value={px} size={15} tickColor />
            <Delta value={12.5} arrow />
            <Delta value={-3.25} arrow />
            <Delta value={0} />
            <Delta value={1250} unit="money" />
            <Delta value={-480.5} unit="money" />
            <Delta value={0.42} unit="pct" />
            <Delta value={2.4} unit="r" />
          </div>
          <div className="rounded-panel border border-line">
            <StatStrip>
              <Stat label="Net" value={fmtMoney(4820)} tone="bull" sub="32 trades" />
              <Stat label="Win rate" value="56.3%" sub="18W 14L" />
              <Stat label="Profit factor" value="1.84" help="Gross profit ÷ gross loss." />
              <Stat label="Avg R" value="+0.62R" tone="bull" />
              <Stat label="Max DD" value={fmtMoney(-1310)} tone="bear" />
            </StatStrip>
          </div>
          <div className="grid max-w-md gap-2">
            <Meter value={78} label="Score" valueText="78" tone="text" marks={[0.5, 0.7]} />
            <Meter value={420} max={1000} label="Daily loss used" tone="auto-risk" valueText="$420 / $1,000" />
            <Meter value={720} max={1000} tone="auto-risk" valueText="$720 / $1,000" />
            <Meter value={910} max={1000} tone="auto-risk" valueText="$910 / $1,000" size="md" />
          </div>
        </div>
      </Section>

      <Section title="Table" note="32px rows, sortable, keyboard rows.">
        <div className="overflow-hidden rounded-panel border border-line">
          <Table columns={cols} rows={rows} rowKey={(r) => r.id} onRowClick={() => setDrw(true)} selectedKey="c" defaultSort={{ key: 't', dir: 'asc' }} />
        </div>
        <div className="mt-3 overflow-hidden rounded-panel border border-line">
          <Table columns={cols.slice(0, 4)} rows={[]} rowKey={(r) => r.id} loading />
        </div>
      </Section>

      <Section title="Panels / states">
        <div className="grid overflow-hidden rounded-panel border border-line md:grid-cols-3 md:divide-x md:divide-line">
          <Panel
            title="Setup radar"
            meta="3 active"
            actions={<IconButton icon="filter" label="Filter" size="sm" />}
          >
            <Skeleton lines={4} />
          </Panel>
          <Panel title="Alerts" flush>
            <EmptyState
              compact
              icon="bell"
              title="No alerts yet today"
              body="Sweeps, shifts and triggers on NQ and ES appear here as they happen."
            />
          </Panel>
          <Panel title="Levels" flush>
            <ErrorState compact title="Couldn’t load levels" error="fetch /api/bars 503" onRetry={() => toast('Retrying')} />
          </Panel>
        </div>
      </Section>

      <Section title="Overlays">
        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => setDlg(true)}>Open dialog</Button>
          <Button onClick={() => setDrw(true)}>Open drawer</Button>
          <Menu
            align="start"
            trigger={(p) => (
              <Button {...p} iconRight="chevron-down">
                Menu
              </Button>
            )}
            items={[
              { kind: 'label', label: 'Sort by' },
              { label: 'Score', onSelect: () => {}, checked: true },
              { label: 'Age', onSelect: () => {}, checked: false },
              { kind: 'separator' },
              { label: 'Edit', icon: 'edit', onSelect: () => {}, shortcut: 'E' },
              { label: 'Delete', icon: 'trash', danger: true, onSelect: () => {} },
            ]}
          />
          <Tooltip content="Consequent encroachment: the 50% line of the FVG.">
            <Button variant="ghost">Tooltip</Button>
          </Tooltip>
          <Button onClick={() => toast({ title: 'Trade saved', body: 'NQ long +$1,850', tone: 'bull' })}>Toast</Button>
          <Button
            onClick={() =>
              toast({ title: 'Trade deleted', action: { label: 'Undo', onClick: () => toast('Restored') } })
            }
          >
            Toast with undo
          </Button>
          <Button onClick={() => toast({ title: 'Daily loss limit 85% used', tone: 'warn' })}>Warn toast</Button>
        </div>
      </Section>

      <Section title="Icons" note="16px, 1.5 stroke.">
        <div className="grid grid-cols-4 gap-px overflow-hidden rounded-panel border border-line bg-line sm:grid-cols-8 lg:grid-cols-12">
          {iconNames.map((n) => (
            <div key={n} className="flex flex-col items-center gap-1.5 bg-bg py-3">
              <Icon name={n} />
              <span className="num text-[10px] text-faint">{n}</span>
            </div>
          ))}
        </div>
      </Section>

      <Dialog
        open={dlg}
        onClose={() => setDlg(false)}
        title="Log trade"
        description="NQ · Long from setup armed 09:42"
        footer={
          <>
            <Button variant="ghost" onClick={() => setDlg(false)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => setDlg(false)}>
              Save trade
            </Button>
          </>
        }
      >
        <div className="grid grid-cols-2 gap-3">
          <Field label="Entry">{(id) => <Input id={id} type="number" defaultValue="21342.25" data-autofocus />}</Field>
          <Field label="Exit">{(id) => <Input id={id} type="number" />}</Field>
          <Field label="Stop">{(id) => <Input id={id} type="number" defaultValue="21318.00" />}</Field>
          <Field label="Qty">{(id) => <Input id={id} type="number" defaultValue="1" />}</Field>
        </div>
      </Dialog>
      <Drawer
        open={drw}
        onClose={() => setDrw(false)}
        title="NQ long"
        meta={<QualityBadge quality="replay" compact />}
        actions={
          <>
            <IconButton icon="chevron-left" label="Previous" />
            <IconButton icon="chevron-right" label="Next" />
          </>
        }
        footer={
          <>
            <Button variant="danger" icon="trash">
              Delete
            </Button>
            <Button className="ml-auto" icon="edit">
              Edit
            </Button>
          </>
        }
      >
        <div className="p-4">
          <StatStrip className="rounded-panel border border-line">
            <Stat size="sm" label="Entry" value="21,342.25" />
            <Stat size="sm" label="Exit" value="21,388.50" />
            <Stat size="sm" label="P&L" value="+$1,850" tone="bull" />
            <Stat size="sm" label="R" value="+2.4R" tone="bull" />
          </StatStrip>
        </div>
      </Drawer>
    </div>
  );
}
