# Killzone — product & engineering spec

Personal trading desk for one trader (Landen) who trades **NQ / ES futures (and MNQ / MES)** with **TJR's model**. It detects his setups live, alerts his phone, shows the live market with the model drawn on the chart, and contains his full trade journal. It is built so a **funded (prop-firm) futures account** can be plugged in later without a rewrite.

This file is the contract every builder follows. If something here is ambiguous, choose the option that keeps module boundaries clean and write the decision in `docs/DECISIONS.md`.

---

## 1. Non-negotiables

1. **$0 running cost.** Vercel Hobby + Supabase Free + free data only. No paid APIs, no LLM API calls at runtime (AI features are optional and off unless a key is configured).
2. **Honest data.** Every price, bar, alert and setup carries a `DataQuality` tag (`realtime | synthetic | delayed | replay`) and the UI always shows it. Never present delayed or synthetic data as real-time.
3. **Alerts, not auto-trading.** The app never places orders on its own. Broker order entry (later) requires an explicit tap-to-confirm in the UI, and is behind a feature flag that is off by default.
4. **Deterministic engine.** The detection engine is pure TypeScript with no I/O and no `Date.now()` inside; the same bars in give the same setups out. All times are epoch ms UTC; session logic converts to America/New_York with correct DST.
5. **Looks like a professional tool, not AI output.** See §7. No gradients, no glassmorphism, no emoji, no stock illustrations, no "Welcome back!" fluff, no lorem ipsum, no fake testimonials, no rounded-everything cards with drop shadows.

## 2. Data strategy (free real-time)

Real-time CME data is licensed and never free. TradingView and Yahoo show CME futures **10 minutes delayed**. US stock prints (Cboe/Nasdaq last sale) are free in real time. So:

| Source | What | Quality | Where it runs |
|---|---|---|---|
| Yahoo chart API `query1.finance.yahoo.com/v8/finance/chart/{sym}?interval=1m&range=1d` | `NQ=F`, `ES=F` 1m bars | `delayed` (~10 min) | server (scanner) |
| Yahoo chart API | `QQQ`, `SPY` 1m bars incl. pre/post (`includePrePost=true`) | `realtime` | server |
| Finnhub WebSocket `wss://ws.finnhub.io?token=` (free key) | `QQQ`, `SPY` trade ticks | `realtime` | **browser only**, while the desk is open |
| Synthetic | NQ ≈ QQQ × r, ES ≈ SPY × r, where r = rolling median of (future close / proxy close) over the last 30 aligned delayed minutes | `synthetic` | both |
| Replay | recorded/generated fixture bars | `replay` | tests, backtest, demo mode |
| Later: ProjectX / Tradovate / Rithmic (funded account) | real futures ticks + fills | `realtime` | server adapter |

Rules:
- Session levels (Asia, London, prior day/week) come from the **delayed futures** bars. They are final before NY opens, so the delay doesn't matter for them.
- Intraday detection during NY uses **synthetic** bars, then re-confirms on delayed futures bars once they arrive (≥10 min later). A setup's `quality` is upgraded from `synthetic` to `delayed-confirmed` (`confirmed: true`) or flagged `diverged: true` if the real bars disagree.
- When the proxy is closed (20:00–04:00 ET), only delayed futures exist; anything detected then is `delayed` and the alert says so.
- Providers implement `MarketDataProvider` (packages/core types). Swapping in a broker feed later is a new provider, nothing else changes.

## 3. Architecture

```
apps/web            Next.js 16 App Router (React 19, TS, Tailwind v4 with our tokens). UI + API routes.
packages/core       Shared types, instruments, ET session clock, math utils. No deps.
packages/engine     TJR detection engine + backtester. Depends on core only. Pure.
packages/data       Market data providers (yahoo, finnhub-browser, synthetic, replay) + bar utils (resample, align).
packages/broker     BrokerAdapter interface, PaperBroker, ProjectX adapter skeleton, prop-firm risk rules engine.
supabase/           SQL migrations (schema, RLS, pg_cron job), seed.
fixtures/           Bar fixtures (JSON) for tests + demo mode.
scripts/            Fixture generator, backtest CLI.
```

**Scanner loop (background alerts with the app closed):** Supabase `pg_cron` runs every minute (Mon–Fri 18:00 ET Sun – 17:00 ET Fri) and `pg_net` POSTs to `https://<app>/api/scan` with header `x-scan-secret`. The route:
1. fetches new 1m bars for `NQ=F, ES=F, QQQ, SPY` from Yahoo, upserts into `bars`;
2. builds synthetic NQ/ES for minutes where futures are still delayed;
3. **re-runs the engine from scratch** over the needed window (prior 2 weeks of 1h/1d for levels, current session of 1m) — stateless and idempotent;
4. diffs the resulting setups against `setups` by deterministic id; stage transitions become `alerts` rows;
5. sends Web Push for alerts that pass the user's notification settings.

Must finish in < 10 s on Vercel Hobby. Cache everything in `bars`; only fetch the tail.

**Live desk (app open):** the browser subscribes to Finnhub ticks for QQQ/SPY (if a key is set in settings) and builds live synthetic 1m bars so the chart's last candle moves tick by tick. It runs the same engine client-side for instant on-chart drawing, and subscribes to Supabase Realtime on `alerts` for server alerts (sound + banner). Without a Finnhub key it polls `/api/bars` every 15 s.

**Auth:** Supabase Auth, email magic link, single user. All tables have RLS `user_id = auth.uid()`. The scanner uses the service role.

**Push:** Web Push with VAPID (`web-push` npm). PWA manifest + service worker so it installs on his Samsung S23 (Chrome) and PC.

## 4. TJR model (what the engine detects)

Source: TJR's public teaching and open-source community implementations. The sequence is **liquidity sweep → market structure shift with displacement → retrace into FVG (or IFVG / broken-structure retest) → entry, stop beyond the sweep swing, target the opposing liquidity**, best inside a killzone, ideally with SMT divergence between NQ and ES.

### 4.1 Building blocks (each is its own tested module)
- **Sessions (ET, configurable):** Asia 20:00–00:00, London 02:00–05:00, NY AM 09:30–11:30 (pre-open 08:30–09:30 tracked), NY lunch 12:00–13:30, NY PM 13:30–16:00. Midnight open (00:00 ET) and NY open (09:30) prices.
- **Liquidity levels:** PDH/PDL (prior RTH+ETH day, 18:00–17:00 ET), PWH/PWL, Asia H/L, London H/L, prior-session NY H/L, equal highs/lows (EQH/EQL: ≥2 swing points within `eqTolerance` ticks), recent unswept swing H/L on 5m/15m. Buy-side above price, sell-side below.
- **Swings:** fractal pivots with left/right `swingLen` (default 2 on 1m, 2 on 5m, 3 on 15m). A swing is confirmed only after its right bars close (no repainting).
- **Sweep:** a bar's wick trades through a level by ≥1 tick **and** that bar (or the next, configurable) closes back on the original side. Record the extreme.
- **Displacement:** a candle (or 2–3 candle run) whose body ≥ `dispBodyAtr` × ATR(14) and body/range ≥ 0.6, usually leaving an FVG.
- **Structure break:** close beyond the most recent opposing swing. After a sweep, the first break in the opposite direction is the **MSS/CHoCH**; continuation breaks are **BOS**.
- **FVG:** 3-candle gap (bull: low[0] > high[2]; bear: high[0] < low[2]) with size ≥ `minFvgTicks`. Track CE (50%), partial/full mitigation. **IFVG:** an FVG that price closes through, which flips polarity.
- **SMT divergence:** within the same window, one of NQ/ES makes a new high (low) past a reference swing/level while the other fails to. Bearish SMT at a buy-side sweep, bullish at a sell-side sweep.
- **HTF bias:** from 1h/4h structure plus the draw on liquidity (nearest untaken PDH/PDL/PWH/PWL). `bull | bear | neutral`.

### 4.2 Setup state machine (per symbol, per direction)
```
watching → swept → shifted → armed → triggered → won | lost
                 ↘ invalidated / expired (any time before triggered)
```
- **swept:** a qualifying level is swept (session H/L, PDH/PDL, EQH/EQL, PWH/PWL; plain swings are lower score).
- **shifted:** within `maxBarsToShift` (default 20 on the entry TF), an opposite MSS with displacement.
- **armed:** an entry zone exists: the FVG created by the displacement leg (default), else an IFVG, else a BOS retest. Entry = zone edge or CE (config). Stop = beyond the sweep extreme + `stopPadTicks`. Target 1 = nearest opposing internal liquidity; Target 2 = opposing session/day level. Compute R:R and **reject if < `minRR` (default 2)**.
- **triggered:** price trades into the entry zone. **won/lost:** target 1 or the stop hit first (bar-level; if both in one bar, assume stop first).
- **invalidated:** price closes beyond the stop before triggering, or the zone is fully violated. **expired:** not triggered within `maxBarsToTrigger`, or the killzone ends (config).
- Setup id = hash(symbol, direction, sweep level id, sweep bar t), so re-runs are idempotent.
- **Score 0–100:** level importance (session/day > swing), killzone (+), SMT (+), HTF bias alignment (+), displacement strength, FVG size vs ATR, R:R. Show the breakdown as a checklist in the UI.

Entry timeframes: 1m and 5m (configurable list). Levels come from 1m/15m/1h/1d bars, resampled from 1m (and daily from Yahoo `1d` for longer lookbacks).

### 4.3 Backtester
`backtest(barsByRoot, config) → { setups, trades, stats }`, using the same state machine bar by bar (no lookahead), 1 contract, fees configurable, stats split by session, level kind, score bucket, direction, weekday. Free history is limited (Yahoo 1m ≈ 7–30 days, 5m ≈ 60 days); the backtester also runs on fixtures.

## 5. Data model (Postgres, Supabase)

All user tables: `user_id uuid not null default auth.uid()`, RLS on.
- `bars(symbol text, tf text, t timestamptz, o h l c float8, v float8, quality text, primary key(symbol, tf, t))`. Service-role write; authenticated read.
- `setups(id text pk, user_id, symbol, tf, direction, stage, score int, quality, confirmed bool, diverged bool, payload jsonb, created_at, updated_at)`
- `alerts(id uuid pk, user_id, setup_id, kind, title, body, symbol, price, quality, read_at, created_at)`. Realtime enabled.
- `push_subscriptions(id, user_id, endpoint unique, keys jsonb, ua, created_at)`
- `trades(id text pk, user_id, account_id, date, time, exit_time, symbol, side, qty, entry, exit, stop, fees, mult, setup_id null, setup_tag, mistakes text[], rating int, notes, imgs text[], source text, created_at, updated_at)`. P&L is computed, not stored.
- `journal_days(user_id, date, plan, review, mood text[], primary key(user_id, date))`
- `settings(user_id pk, engine jsonb, notifications jsonb, data jsonb, risk jsonb, ui jsonb)`
- `accounts(id, user_id, name, kind 'paper'|'evaluation'|'funded', broker 'none'|'projectx'|'tradovate'|'rithmic', firm text, rules jsonb, start_balance, created_at)`
- Storage bucket `screenshots` (private, per-user folder).

## 6. App map

Desktop has a left rail; mobile has a bottom tab bar (Desk · Setups · [+] · Journal · More).

| Route | Purpose |
|---|---|
| `/desk` (home) | **The desk.** Big live chart (lightweight-charts v5) for NQ/ES/MNQ/MES with overlays: session boxes, liquidity levels (labelled, swept ones struck through), FVGs, swings, MSS/BOS marks, active setup entry/stop/target lines. Right rail: **Setup radar** (active setups by stage with a TJR checklist and score), **Levels** (with distance in points), **Session clock** (current killzone, countdown to the next), **Alerts feed**. Top strip: NQ/ES prices with quality badges, HTF bias, today's P&L vs daily loss limit. |
| `/setups` | Every detected setup (filters: stage, symbol, session, score, outcome) + model performance stats. `/setups/[id]`: chart replay of that setup, checklist, timeline of stage events, "Log trade from this setup". |
| `/journal` | Calendar (P&L by day, notes dot), day view: pre-market plan, review, mood, that day's setups vs trades taken ("valid setups skipped", "trades outside the model"). |
| `/trades` | Sortable/filterable table, trade detail drawer, log/edit form (prefill from setup), screenshots (Supabase Storage), CSV import (TradingView Paper Trading history: FIFO round trips) and export. Port all behaviour from the existing journal (see `docs/LEGACY_JOURNAL.md`). |
| `/analytics` | KPIs (net, win rate, PF, expectancy, avg R, drawdown, streaks), equity curve, daily P&L, breakdowns (setup, symbol, session, weekday, hour, side, mistakes), **model adherence** (P&L of trades that matched a detected setup vs not). |
| `/playbook` | The TJR rules as an editable checklist and the engine config (sessions, levels on/off, swing lengths, minRR, entry mode). Changes re-run detection. |
| `/backtest` | Run the model on stored history or fixtures; results table + equity + breakdowns. |
| `/account` | Accounts & prop-firm risk rules (presets: Topstep 50K, Apex 50K, custom), daily loss / trailing drawdown meters, broker connection (ProjectX: "coming when funded"), data sources status + Finnhub key, notifications (push on/off per alert kind, quiet hours, sound), import/export, sign out. |

Keyboard: `N` log trade, `1/2` switch NQ/ES, `G then D/S/J/T/A` navigation, `/` search. Everything works at 360 px wide.

## 7. Design language — "terminal-grade, quiet"

The reference points are Bloomberg/IBKR density with Linear-level polish. Dark-first, with an equal-quality light theme.

- **Type:** IBM Plex Sans (UI), IBM Plex Mono (all numbers, prices, times, tickers). Base 13px, line-height 1.4. Sizes: 11 / 12 / 13 / 15 / 20 / 28. Numbers always tabular, right-aligned in tables.
- **Colour tokens (dark / light):** `--bg #0B0D10 / #FFFFFF`, `--panel #111419 / #FAFAFA`, `--raised #171B21 / #F3F4F6`, `--line #222831 / #E5E7EB`, `--text #E6E8EB / #0F1115`, `--muted #8B93A1 / #5F6673`, `--bull #22C55E`-ish tuned to `#2BB673 / #0E8A4E`, `--bear #F0524F / #D92D3A`, `--accent #5B8CFF / #2F5BEA` (focus, selection, links only), `--warn #E0A43A / #B7791F`. Killzone bands use the text colour at 4–6% alpha, never a hue. Bull/bear colours are for money and direction only.
- **Shape:** 1px hairlines between regions rather than floating cards. Radius 4px on controls, 6px on panels; no shadows except menus and dialogs. Panel padding 12px, gaps 8–12px. Dense tables (row height 32px desktop).
- **Motion:** 120–160 ms ease-out on state changes only. New alerts slide into the feed; nothing bounces. Respect `prefers-reduced-motion`.
- **Iconography:** one consistent stroke icon set (inline SVG, 1.5px stroke, 16px). No emoji anywhere.
- **Copy:** short, literal, trader vocabulary (PDH, Asia high, MSS, FVG, CE, R). Sentence case. Empty states say what will appear and how to get it.
- **Quality bar:** real loading skeletons, real empty states, error states with retry, every control keyboard-reachable with a visible focus ring, contrast AA, no layout shift, no horizontal scroll at 360px.

Components live in `apps/web/src/components/ui` (Button, IconButton, Input, Select, Segmented, Tabs, Badge, QualityBadge, Price (mono, flashes on change), Delta, Stat, Table, Drawer, Dialog, Menu, Tooltip, Toast, Kbd, Meter, Skeleton, EmptyState, Panel (header + body + hairline)). Feature code never hard-codes colours; it uses tokens.

## 8. Build ownership (parallel agents)

| Agent | Owns (only writes here) | Delivers |
|---|---|---|
| **A · Engine** | `packages/core`, `packages/engine`, `scripts/gen-fixtures.ts`, `scripts/backtest.ts`, `fixtures/` | All §4 modules + state machine + backtester, vitest suites with fixture days covering each building block and full setups (long + short, SMT, invalidation, expiry), and a fixture generator producing realistic NQ/ES/QQQ/SPY 1m days with planted setups. |
| **B · Data & backend** | `packages/data`, `supabase/`, `apps/web/src/app/api/**`, `apps/web/src/server/**`, `apps/web/public/sw.js`, `apps/web/src/app/manifest.ts` | Providers + synthetic builder + resample utils (tested), schema/RLS/cron migration, scan route, bars/setups/alerts/trades/journal/settings API (or server actions in `src/server`), Web Push (subscribe, send, VAPID), PWA, Supabase client helpers, demo mode (replay fixtures when no Supabase env). |
| **C · Design system & Desk** | `apps/web/src/components/ui/**`, `apps/web/src/app/globals.css`, `apps/web/src/app/layout.tsx`, `apps/web/src/app/(app)/layout.tsx`, `apps/web/src/components/shell/**`, `apps/web/src/features/desk/**`, `apps/web/src/features/chart/**`, `apps/web/src/app/(app)/desk/**`, `apps/web/src/app/(app)/setups/**`, `apps/web/src/features/setups/**` | Tokens + all UI primitives first (others import them), app shell (rail, mobile tabs, top strip, command shortcuts), the live chart with model overlays, the desk, setups list/detail, alert banner + sound. |
| **D · Journal & analytics** | `apps/web/src/features/{journal,trades,analytics,backtest}/**`, `apps/web/src/app/(app)/{journal,trades,analytics,backtest}/**` | Port of the existing journal (all features), screenshot attachments, CSV import/export, analytics, model-adherence, backtest page. |
| **E · Broker, risk & settings** | `packages/broker`, `apps/web/src/features/{account,playbook}/**`, `apps/web/src/app/(app)/{account,playbook}/**` | BrokerAdapter, PaperBroker, ProjectX adapter skeleton (typed against their public API docs, disabled), prop-firm rules engine + presets with tests, account/risk page, playbook/config page, notifications & data-source settings UI. |

Shared contracts live in `packages/core/src/types.ts` (written before the agents start). **Do not change an existing type's meaning.** Add fields as optional; if you need a breaking change, write it in `docs/CONTRACT_REQUESTS.md` and work around it.

Data access from UI goes through `apps/web/src/server/*` functions (agent B) whose signatures are in `docs/API.md` (agent B writes it first, early). Until B lands, UI agents use `apps/web/src/lib/demo-data.ts`-style local fixtures behind the same function names.

**Don't run `npm install`** (concurrent installs corrupt the workspace). Installed: next 16, react 19, lightweight-charts 5, @supabase/supabase-js, @supabase/ssr, web-push, zod, clsx, @fontsource/ibm-plex-sans, @fontsource/ibm-plex-mono, tailwindcss 4, vitest, tsx, typescript. If you need something else, add it to `docs/DEPS_REQUESTS.md` and write a small local implementation instead.

The network is sandboxed: Yahoo/Finnhub/Supabase are not reachable from the build machine. Test against fixtures. Write providers carefully against their documented response shapes and include a recorded sample response in `fixtures/`.

## 9. Definition of done
- `npx tsc -b`, `npx vitest run` and `npm run build` pass.
- Demo mode: with no env vars set, `npm run dev` shows a fully working desk replaying fixture days (setups forming live, alerts firing) so the app can be reviewed without any accounts.
- Every page is screenshotted at 1440×900 and 390×844, in dark and light, and reviewed against §7 before calling it done (`python3` + playwright is available).
