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
