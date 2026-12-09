# Internal API contract

UI code imports **only** these modules for data. Agent B implements them; everyone else codes against these signatures from day one. Types come from `@kz/core`.

## `@kz/engine` (agent A)
```ts
export const DEFAULT_SESSIONS: SessionWindow[];
export const DEFAULT_ENGINE_CONFIG: EngineConfig;
export const INSTRUMENTS: Record<TradeSymbol, InstrumentSpec>;
export function runEngine(input: EngineInput): EngineSnapshot;              // pure, deterministic
export function backtest(input: EngineInput & { fees?: number; contracts?: number }): BacktestResult;
export function sessionAt(t: number, sessions: SessionWindow[]): SessionWindow | null;
export function nextSession(t: number, sessions: SessionWindow[]): { session: SessionWindow; startsAt: number };
export function resample(bars: Bar[], tf: Timeframe): Bar[];
export function etParts(t: number): { y: number; m: number; d: number; hh: number; mm: number; dow: number; tradingDate: string };
export interface BacktestResult { setups: Setup[]; trades: BacktestTrade[]; stats: BacktestStats }
```

## `@/lib/api` (agent B) — client-safe, works in demo mode (no env) via localStorage + fixtures
```ts
getSettings(): Promise<UserSettings>
saveSettings(patch: Partial<UserSettings>): Promise<UserSettings>

listTrades(): Promise<Trade[]>
saveTrade(t: Trade): Promise<Trade>
deleteTrade(id: string): Promise<void>
importTrades(ts: Trade[]): Promise<{ added: number; skipped: number }>
uploadScreenshot(file: File): Promise<{ path: string; url: string }>
screenshotUrl(path: string): string

listJournalDays(from: string, to: string): Promise<JournalDay[]>
saveJournalDay(d: JournalDay): Promise<JournalDay>

listSetups(f?: { from?: number; to?: number; root?: Root; stages?: SetupStage[] }): Promise<Setup[]>
getSetup(id: string): Promise<Setup | null>

listAlerts(limit?: number): Promise<Alert[]>
markAlertsRead(ids: string[]): Promise<void>
subscribeAlerts(cb: (a: Alert) => void): Unsubscribe

getBars(root: Root, tf: Timeframe, from: number, to: number): Promise<QualifiedBar[]>  // merged: delayed futures + synthetic tail

listAccounts(): Promise<Account[]>
saveAccount(a: Account): Promise<Account>
deleteAccount(id: string): Promise<void>

pushStatus(): Promise<'unsupported' | 'denied' | 'off' | 'on'>
enablePush(): Promise<void>
disablePush(): Promise<void>
sendTestPush(): Promise<void>

isDemo(): boolean
```

## `@/lib/live` (agent B)
```ts
/** Live 1m bars for a root. Emits the full history once, then updates (same t = replace last bar). */
subscribeLiveBars(root: Root, cb: (u: { bars: QualifiedBar[]; last: QualifiedBar; quality: DataQuality }) => void): Unsubscribe
/** Current market clock (real time, or the replay clock in demo mode). Use this instead of Date.now() in UI. */
now(): number
onClock(cb: (t: number) => void): Unsubscribe
```
Demo mode replays a fixture day starting 08:45 ET at 30× speed, looping, so setups visibly form and alerts fire.

## API routes (agent B)
- `POST /api/scan` (x-scan-secret) — scanner tick, returns `{ ok, newAlerts, ms }`
- `GET /api/bars?root=NQ&tf=1m&from=&to=`
- `POST /api/push/subscribe`, `POST /api/push/unsubscribe`, `POST /api/push/test`
- `GET /api/health` — data source status per feed (last bar time, quality, lag)

---

## Implementation notes & extensions (agent B)

Status: `@/lib/api` and `@/lib/live` are implemented (`apps/web/src/lib/api.ts`, `apps/web/src/lib/live.ts`). Signatures above are unchanged; everything below is additive.

### Demo mode
- `isDemo()` is true when `NEXT_PUBLIC_SUPABASE_URL` / anon key are unset, or `NEXT_PUBLIC_DEMO=1`.
- Store: localStorage keys `kz.demo.*` (trades, journal, settings, accounts, alerts, push). First load seeds 12 sample trades, 2 journal days and a "Paper" account (`id: 'paper-default'`).
- Screenshots: `uploadScreenshot` stores a down-scaled data URL in localStorage; `screenshotUrl(path)` returns it synchronously. In real mode `screenshotUrl` returns `/api/screenshot?path=…` (auth-checked redirect to a signed URL) — use it directly in `<img src>`.
- Market: `GET /api/demo/market` serves `fixtures/` (Agent A) when present; otherwise a deterministic generated NQ/ES market (6 days, planted London-low sweep at 09:48 ET). Replay runs 08:45 → 16:00 ET of the last day at 30×, looping (~14.5 min per lap). The replay clock survives reloads within the tab (sessionStorage).
- Every closed replay minute re-runs `runEngine` as of that minute, diffs setups (`lib/alerts-diff.ts`, same code as the scanner) and emits alerts through `subscribeAlerts`. At the start of each lap the demo alert feed and setups are cleared.

### Extra exports in `@/lib/live`
```ts
interface LiveBarsUpdate { bars: QualifiedBar[]; last: QualifiedBar; quality: DataQuality }
// subscribeLiveBars passes the full current array every update (cheap, same reference semantics as before).
// Use `last` for chart.update(); if last.t < your previous last.t the demo looped → call setData(bars).

/** Engine snapshot (levels, swings, FVGs, breaks, sweeps, SMT, bias, setups) recomputed on every closed minute.
 *  Demo: from the replay. Real: runEngine client-side over live NQ+ES bars. Use this for chart overlays/radar
 *  instead of running the engine yourself. */
subscribeSnapshot(cb: (s: EngineSnapshot) => void): Unsubscribe
/** Demo only: setup list changes (no-op in real mode). */
subscribeDemoSetups(cb: (s: Setup[]) => void): Unsubscribe
/** Demo badge info, null in real mode: { label, source: 'fixture'|'generated', speed, start, end } */
replayInfo(): {...} | null
/** Demo only: restart replay at 08:45 ET. */
restartReplay(): void
```

### Extra exports in `@/lib/api`
```ts
newId(): string                       // uuid for new trades/accounts
fetchBars(root, tf, from, to): Promise<BarsResponse>   // real mode: bars + synthetic { ratio, samples, lastRealT, syntheticFrom, lowConfidence }
```

### Other modules (client-safe)
- `@/lib/defaults` — `defaultSettings()`, `mergeSettings(base, patch)`, `DEFAULT_ACCOUNT`. Defaults: engine = `DEFAULT_ENGINE_CONFIG`; notifications push on, sound on, kinds `armed/trigger/outcome`, minScore 60; ui dark, NQ, orderEntry false, timezone `America/Denver`.
- `@/lib/engine-bridge` — `runEngine`, `defaultEngineConfig()`, `hasRealEngine()`. Wraps `@kz/engine` with a tiny fallback while the engine is unfinished. Web code should import the engine through this (or `@kz/engine` directly for pure helpers like `resample`, `etParts`).
- `@/lib/alerts-diff` — `diffSetups`, `shouldNotify`, `inQuietHours`, `alertTitle`, `alertBody` (pure).
- `@/lib/demo/store` — `resetDemo()` for a "reset demo data" button.

### Behaviour notes
- `saveSettings(patch)` merges section-wise (`engine`, `notifications`, `data`, `ui` are each shallow-merged), so passing a partial section is fine.
- `saveTrade` assigns `id` (if empty), `createdAt`, `updatedAt`. `importTrades` dedupes by id and by `date|time|symbol|side|qty|entry|exit`.
- `listSetups` returns newest first. In demo it returns the replay's current setups.
- Alert ids are stable per transition (`${setupId}:${stage}` in demo; uuid in real mode with a unique `key`).
- `pushStatus()` in demo reflects a local flag + Notification permission; demo "push" uses local service-worker notifications while the tab is hidden.

### API route details
- `GET /api/bars?root=NQ|ES&tf=1m|5m|15m|1h|4h|1d&from=<ms>&to=<ms>` → `{ bars, synthetic, quality }`. Requires a signed-in session (cookie). Max span 31 days.
- `GET /api/screenshot?path=<storage path>` → 302 to a 1 h signed URL (only the owner's folder).
- `GET /api/auth/callback?code=…&next=/desk` — magic-link landing (sets the session cookie).
- `POST /api/auth/sign-out`.
- `GET /api/demo/market` — demo fixtures (404 outside demo mode).
- `POST /api/scan` — header `x-scan-secret: $SCAN_SECRET` (or `Authorization: Bearer $SCAN_SECRET`); body optional `{ "force": true }`. Returns `{ ok, newAlerts, pushed, ms, timings }`.
- `GET /api/health` — `{ ok, mode, feeds: { 'NQ=F': { lastBarT, lagMin, quality } ... }, config: { supabase, serviceRole, vapid, scanSecret } }` (booleans only, no secrets).
