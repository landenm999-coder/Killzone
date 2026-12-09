# Killzone design system

"Terminal-grade, quiet." Bloomberg density, Linear polish. Dark first, equal-quality light.
Everything here is implemented in `apps/web/src/app/globals.css` and `apps/web/src/components/ui`.
Import primitives only from `@/components/ui`. A live catalogue is at **`/desk/kit`** (dev only) — check
your screen against it in both themes.

---

## 1. Tokens

Tailwind's default palette is **removed** (`--color-*: initial`). Only these colours exist, so
`bg-zinc-900`, `text-white`, `text-green-500` etc. will not compile to anything. Use the token utilities.

| Token | Utility | Dark | Light | Use for |
|---|---|---|---|---|
| `--bg` | `bg-bg` | `#0B0D10` | `#FFFFFF` | page background, inputs |
| `--panel` | `bg-panel` | `#111419` | `#FAFAFA` | rails, top strip, dialogs, drawers |
| `--raised` | `bg-raised` | `#171B21` | `#F3F4F6` | selected segment, menus, tooltips, meter track |
| `--line` | `border-line` | `#222831` | `#E5E7EB` | every hairline |
| `--line-strong` | `border-line-strong` | `#2E3541` | `#D1D5DB` | hover borders, focus-adjacent edges |
| `--text` | `text-text` | `#E6E8EB` | `#0F1115` | primary text |
| `--muted` | `text-muted` | `#8B93A1` | `#5F6673` | labels, secondary text |
| `--faint` | `text-faint` | `#5C6370` | `#8A909B` | placeholders, tertiary meta, disabled |
| `--bull` | `text-bull` `bg-bull-soft` | `#2BB673` | `#0E8A4E` | **long / profit / won only** |
| `--bear` | `text-bear` `bg-bear-soft` | `#F0524F` | `#D92D3A` | **short / loss / lost / errors only** |
| `--accent` | `text-accent` `bg-accent-soft` | `#5B8CFF` | `#2F5BEA` | focus, selection, links, primary button. Not decoration |
| `--warn` | `text-warn` `bg-warn-soft` | `#E0A43A` | `#B7791F` | delayed/synthetic data, approaching limits |
| `--hover` / `--press` | `bg-hover` `bg-press` | text @ 5% / 9% | | row and ghost-button hover/press |
| `--band` | `bg-band` | text @ 5% | | killzone/session bands. Never a hue |

Other tokens: `rounded-ctl` (4px, controls), `rounded-panel` (6px, panels/dialogs), `shadow-pop` (menus,
tooltips, dialogs, toasts — the only shadows), `ease-out` + `--dur` 140ms, animations
`animate-in-fade | animate-in-slide | animate-in-up | animate-in-right | animate-pulse-soft`.

**Type** — IBM Plex Sans for UI, IBM Plex Mono for every number, price, time, ticker. Base 13px / 1.4.
Scale utilities: `text-11 text-12 text-13 text-15 text-20 text-28` (only these). Helper classes:
- `.num` — Plex Mono + tabular figures. Put it on any element that shows numbers.
- `.label-caps` — 11px uppercase muted label (stat labels, column headers, group labels).
- `.hairline-b` / `.hairline-t` — 1px inset line without changing layout height.

**Theme** — `<html data-theme="dark|light|system">`, set before paint from `localStorage['kz-theme']`.
Use `useTheme()` from `@/hooks/useTheme` to read/change it. Never branch on theme in components;
tokens switch automatically. For canvas (charts) read computed CSS vars (`readTokens()` in `features/chart`).

## 2. Layout rules

- Regions are separated by **1px hairlines**, not floating cards. A page is: header row (h-12, title
  15px semibold + actions) → optional `StatStrip` → content. Use `Panel` (bare) inside columns split
  with `divide-x divide-line` / `border-line`.
- `Panel variant="boxed"` (border + 6px radius + panel bg) only for standalone blocks on an otherwise
  empty page (settings groups, forms). Never boxes inside boxes. **No shadows on panels.**
- Spacing: panel padding 12px (`p-3`), gaps 8–12px (`gap-2`/`gap-3`). Page gutters 16px desktop,
  12px mobile.
- Tables: 32px rows (`density="compact"`), numbers right-aligned mono, header `label-caps`.
- Control heights: 24 (sm) / 28 (md, default) / 36 (lg — mobile primary actions).
- Mobile: everything works at 360px. No horizontal page scroll; wide tables scroll inside their
  container. Bottom tab bar is 56px + safe area; leave `pb-[calc(56px+env(safe-area-inset-bottom))]`
  — the `(app)` layout already pads `<main>` for you.
- Icons: `<Icon name>` only (16px, 1.5 stroke). 14px inside sm controls. No emoji anywhere.

## 3. Primitives

| Component | Props (key) | Use when |
|---|---|---|
| `Button` | `variant: primary\|secondary\|ghost\|danger`, `size: sm\|md\|lg`, `icon`, `iconRight`, `loading`, `shortcut`, `block` | One `primary` per view max (Save, Log trade). `secondary` default. `ghost` in toolbars. `danger` for delete. |
| `IconButton` | `icon`, `label` (required, = aria-label + title), `active`, `badge`, `variant` | Toolbars, close buttons, bell. |
| `Input` | `icon`, `suffix`, `numeric`, `invalid`, `size` | `type="number"` auto-mono + right-aligned. Use `suffix="pts"`/`"$"`. |
| `Textarea` | `invalid`, `rows` | Plan/review/notes. |
| `Select` | `options`, `value`, `onChange(v)`, `placeholder` | Native select — symbol, account, side. |
| `Field` | `label`, `hint`, `error`, `inline`, `children(id)` | Wrap every form control: `<Field label="Entry">{id => <Input id={id}/>}</Field>`. `inline` for settings rows. |
| `Switch` | `checked`, `onChange`, `label` | Settings on/off. |
| `Checkbox` | `checked`, `onChange`, `label` | Lists / bulk select. |
| `Chip` | `selected`, `onChange`, `tone` | Multi-select tags: mistakes (`tone="bear"`), mood, filters. |
| `Segmented` | `options`, `value`, `onChange`, `label`, `mono`, `size` | 2–5 exclusive choices inline: timeframe, NQ/ES, Long/Short, chart range. |
| `Tabs` + `TabPanel` | `items {value,label,count}`, `value`, `onChange`, `label`, `fill`, `idBase` | Switch panels within a region (rail tabs, day view sections). |
| `Badge` | `tone`, `dot`, `mono` | Status labels: stage, LONG/SHORT (`mono`), level kind. |
| `QualityBadge` | `quality`, `compact`, `noTooltip` | **Required** next to every price/bar source/alert/setup. Tooltip explains the source. |
| `Dot` | `tone`, `pulse` | Inline status dots (unread, live). |
| `Kbd` | children | Keyboard hints. |
| `Price` | `value`, `decimals`, `flash`, `tickColor`, `size` | Every live price. Flashes bull/bear on change. |
| `Delta` | `value`, `unit: pts\|money\|pct\|r`, `arrow`, `plain`, `size` | Any signed number (P&L, change, R). Colours itself. |
| `Stat` / `StatStrip` | `label`, `value`, `sub`, `tone`, `size`, `help` | KPIs. Put Stats inside a `StatStrip` (hairline-divided row, 2-col grid on mobile). |
| `Meter` | `value`, `max`, `tone` (`auto-risk` = muted→warn→bear), `valueText`, `marks`, `size` | Score, daily-loss usage, drawdown, progress to target. |
| `Table<T>` | `columns: Column<T>[]` (`cell`, `sortValue`, `numeric`, `width`, `hideBelow`), `rows`, `rowKey`, `onRowClick`, `selectedKey`, `sort`/`defaultSort`, `loading`, `empty`, `rowClassName` | All tabular data. Rows are keyboard-activatable. Give it a scroll container for sticky headers. |
| `Panel` | `title`, `meta`, `actions`, `flush`, `variant: bare\|boxed` | Every region: 36px header with hairline + body. `flush` for tables/lists. |
| `Dialog` | `open`, `onClose`, `title`, `description`, `footer`, `size`, `dismissible` | Short focused tasks (log trade, confirm delete). Bottom sheet on mobile. Put `data-autofocus` on the first field. |
| `Drawer` | `open`, `onClose`, `title`, `meta`, `actions`, `footer`, `side: auto\|right\|bottom`, `width` | Detail views (trade detail with prev/next), mobile "More" sheet. |
| `Menu` | `trigger(props)`, `items` (`item\|separator\|label`, `checked`, `danger`, `shortcut`), `align` | Overflow actions, sort pickers. Spread `props` onto your trigger button. |
| `Tooltip` | `content`, `side`, `wide` | Explanations of abbreviations/numbers. Never interactive content. |
| `toast()` / `Toaster` | `toast({title, body, tone, action, duration})` | Confirmations, undo (`action: {label:'Undo', onClick}`), errors. Toaster is mounted by the shell. |
| `Skeleton` | `className` or `lines` | Loading placeholders matching final layout (no spinners for page loads). |
| `EmptyState` | `icon`, `title` (what appears), `body` (how to get it), `action`, `compact` | Every list/table with no rows. |
| `ErrorState` | `title`, `error`, `onRetry`, `compact` | Every failed fetch. Always offer retry. |
| `Spinner` | `size` | Inside buttons only (`loading`). |

Formatting (`@/components/ui` re-exports `format.ts`): `fmtPrice`, `fmtPts`, `fmtMoney`, `fmtPct`, `fmtR`,
`fmtRR`, `fmtTime` (ET, 24h), `fmtDate`, `fmtDateTime`, `fmtDuration`, `fmtCountdown`, `fmtAgo(t, now)`,
`signTone`. Negative numbers use a true minus (−). Use these instead of `toFixed` in JSX.

Hooks (`@/hooks/*`): `useTheme`, `useHotkeys`, `useNow` (market clock tick), `useMediaQuery`,
`useFocusTrap`, `useScrollLock`, `useLocalStorage`.

## 4. Do / don't

Do
- Mono + tabular for all numbers; right-align numbers in tables.
- Colour only for direction (long/short), money (+/−), and state (won/lost, warn, quality).
  Everything else is text/muted/faint on bg/panel.
- Short, literal, sentence-case copy with trader vocabulary: "PDH swept", "Armed · FVG 21,342.25",
  "No setups yet today. They appear here when a level is swept inside a killzone."
- Every list has loading (Skeleton), empty (EmptyState saying what will appear + how), and error
  (ErrorState with retry) states.
- Visible focus ring on everything (`:focus-visible` is global — don't remove outlines).
- Use `live.now()` / `useNow()` for "now", never `Date.now()` (demo mode runs a replay clock).

Don't
- Gradients, glass/blur, glow, drop shadows on panels, coloured section backgrounds.
- Emoji, illustrations, "Welcome back!", exclamation marks, lorem ipsum, fake data presented as real.
- Rounded-everything cards with shadow; cards inside cards; more than one primary button per view.
- Hard-coded hex/rgb or Tailwind palette colours in feature code. Arbitrary font sizes outside the scale.
- Accent as decoration (headings, icons, borders). Accent = interactive/selected only.
- Centered marketing layouts. Content starts top-left and is dense.

## 5. Shell contracts

- The `(app)` layout renders the rail/tab bar/top strip, `Toaster`, alert banner, and global hotkeys
  (`N` log trade, `1`/`2` NQ/ES, `G` then `D/S/J/T/A/B/P/C`, `/` search, `?` shortcuts).
- Pages render their own header: `<PageHeader title actions />` from `@/components/shell` gives the
  standard 48px header row with hairline.
- Instrument choice (NQ/ES/MNQ/MES) is shared via `useInstrument()` from `@/components/shell`.
- "+ Log trade" opens `TradeFormDialog` from `@/features/trades` (agent D) if exported, with props
  `{ open, onClose, initial?: Partial<Trade> }`; otherwise it links to `/trades?new=1`.
  Setup detail passes `initial = { setupId, symbol, side, entry, stop, date, time, source: 'setup' }`.
