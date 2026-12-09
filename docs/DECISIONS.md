# Decisions


## Agent B · data & backend (2026-12-08)
- **Composite primary keys** `(user_id, id)` on `setups`, `trades`, `accounts` (SPEC said `id text pk`). Setup ids are deterministic hashes that would collide across users; trade/account ids come from the client. Upserts rely on the default `user_id = auth.uid()`.
- **`alerts` extra columns**: `key text` (idempotency, `unique(user_id, key)`, e.g. `<setupId>:armed`) and `t timestamptz` (market time of the event; `created_at` stays insert time). Scanner inserts with `ON CONFLICT DO NOTHING RETURNING`, so a transition can never alert twice. `symbol` holds the root.
- **`settings.active_account_id`** column backs `UserSettings.activeAccountId`. Rows store partial JSON; the app merges `defaultSettings()` section-wise, so new config keys never need a data migration.
- **Synthetic bars are never stored**; `bars` holds only Yahoo data (futures `delayed`, QQQ/SPY `realtime`). `/api/bars` and the scanner stitch the synthetic tail on read. The forming bar is dropped (futures: anything newer than now−10 min).
- **Confirmation/divergence** lives in the pure diff (`apps/web/src/lib/alerts-diff.ts`): a synthetic setup reproduced on non-synthetic bars → `confirmed: true` (+ `system` alert); a synthetic active setup that disappears once delayed bars cover its sweep → `invalidated` + `diverged: true` (+ alert). Expired setups never alert. Transitions older than 20 min (cold start/backfill) are stored but not alerted.
- **Scanner reads bars through `kz_bars()` RPC** (one JSON payload; avoids the 1000-row PostgREST cap) and keeps a warm in-memory cache per function instance, so a warm scan fetches only the Yahoo tail.
- **Retention**: daily cron deletes 1m bars > 45 days and alerts > 90 days (Supabase Free 500 MB).
- **Demo market**: `/api/demo/market` serves `fixtures/` (picks the best planted NY-session won setup, SMT preferred — currently 2026-11-03 — plus 10 prior days); falls back to a generated market in the browser.
- **Engine access in the web app** goes through `@/lib/engine-bridge` (fallback detector only while `@kz/engine` lacked `runEngine`; it now uses the real engine).
- **No middleware/proxy**: session cookies are set by `/api/auth/callback` and refreshed by the browser client; server code uses `getSessionUser()` / `requireUser()` from `@/server/supabase`.
## Integration follow-ups (from agent E)
- Top strip "today" should use futures trading date (`tradingDate` / `computeRiskStatus` from @kz/broker).
- /trades must handle `?import=1` and `?export=1`.
- /api/health response shape must match DataSourcesCard expectations.

## Engine (agent A)

Judgement calls in `packages/engine` / `packages/core`. Every number lives in `DEFAULT_ENGINE_CONFIG`.

- **Timestamps.** Event times (`Setup.events[].t`, `createdAt`, `Sweep.t`, `reclaimedAt`, `StructureBreak.t`) are the **open time of the bar** on which the thing happened (it is known at that bar's close). `confirmedAt` fields (swings, FVGs) are the close time of the confirming bar. A bar is visible at `asOf` when `t + 1m <= asOf`; higher-TF buckets still forming at `asOf` are dropped, so nothing repaints.
- **Killzones.** London 02:00–05:00, NY AM 09:30–11:30 and NY PM 13:30–16:00 are killzones; Asia, NY pre-open and lunch are tracked but not. `killzoneOnly` defaults to true. `sessionAt` returns null while futures are closed (Fri 17:00 → Sun 18:00, daily 17:00–18:00 halt). Exchange holidays are not modelled.
- **Sweepable levels default** = session/day/week levels + EQH/EQL. Plain swings (`SWING_H/L`, 5m/15m) are excluded from *starting* setups to keep alerts to real liquidity (they still score lower if added to `sweepableLevels`), but they count as **targets**.
- **Level validity.** PDH/PDL and prior-day NY (09:30–16:00) H/L: valid through the next trading day. Asia/London/NY AM H/L, midnight open, NY open: until the end of their trading day. PWH/PWL: the following week. Swing levels and EQH/EQL: 24 h. The first fixture week is partial (Wed–Fri), so its PWH/PWL come from 3 days.
- **NY_H/NY_L** has two flavours (distinguishable by `label` / `formedAt`): the NY AM session (formed 11:30, for PM trades) and the prior day's full NY session.
- **EQH/EQL**: two 5m swings within `eqToleranceTicks` (6) and 12 h, with no trade through the nearer one between them. Price = the outer of the two.
- **Sweep vs run.** A wick ≥ 1 tick through, with a close back inside on that bar or the next (`sweepReclaimBars` 1). Before the MSS, a close back beyond the swept level invalidates ("a run, not a sweep"), which is stricter than "close beyond the stop" in SPEC §4.2. Configurable via `invalidateOnLevelClose`.
- **Multi-level sweeps.** One bar taking several levels on the same side makes one setup, on the most important level (`levelImportance`), tie → the deeper level.
- **Superseding.** A newer same-direction sweep expires an older setup that is still in `swept` (no MSS yet). Once shifted, setups are independent.
- **MSS.** The first opposite close through the most recent confirmed swing (1m len 2 / 5m len 2) **with displacement** within `maxBarsToShift`. A break without displacement does not count; the engine keeps waiting.
- **Displacement.** Body ≥ 1.5 × ATR(14) of the bar *before* the move, body/range ≥ 0.6, up to 3 same-direction candles.
- **Entry zone order.** FVG from the leg (largest open gap whose middle candle is at/after the sweep), then IFVG (opposite FVG the leg closed through; it waits one bar after the MSS so the leg's own FVG can confirm first), then BOS retest after `maxBarsToArm` (3). FVG min size = max(`minFvgTicks` 4, 0.2 × ATR).
- **Targets.** T1 = nearest untaken opposing liquidity beyond the leg's extreme (anything the leg already ran is taken). T2 = next major (session/day/week) level beyond T1. Strict reading of SPEC: if T1 gives R:R < `minRR`, the setup is invalidated with the reason, not moved to a farther target.
- **Outcomes.** Trigger and stop in the same bar = lost. No win on the trigger bar itself (bar order unknown). Price reaching T1 before entry = expired ("missed"). Triggered trades are closed at the trading-day end (`closeAtDayEnd`), won/lost by sign. Pre-trigger setups expire at the end of the killzone they formed in.
- **Rejected setups are kept** as `invalidated` with the reason in the last event's note (R:R, SMT/bias required), so the UI can show "valid setups skipped" and why. Alerting should key on `armed` / `triggered` and `minScore`.
- **SMT.** Compares the other root's *matching* level (same kind and formation time; nearest within 30 min for swing/EQ levels) over the 10 minutes before the sweep up to the reclaim close. If the other root took its level before that window, no SMT is claimed.
- **HTF bias.** Sum of three votes: last 1h break, last 4h break, nearer untaken PDH/PWH vs PDL/PWL. 4h/1d buckets anchor at 18:00 ET.
- **Score.** 7 weighted items summing to 100 (level 25, killzone 15, SMT 15, bias 15, displacement 10, FVG 10, R:R 10). Neutral bias gets a third. Full-marks thresholds are expressed relative to config (2 × `dispBodyAtr`, 4 × `minFvgAtr`, 2 × `minRR`).
- **Ids.** `kz_` + 14-hex cyrb53 of `root|direction|levelId|sweepT|tf`. `tf` is included so 1m and 5m setups on the same sweep don't collide.
- **Backtester** = one causal engine pass (equivalent to replaying bar by bar, proven by the no-lookahead test at 49 checkpoints). Trades = triggered setups that resolved; fees are per contract round trip.
- **Contract additions** (optional only, appended to `types.ts` via declaration merging): `Level.validUntil/label/tf`, `FVG.filledAt/size`, `Setup.tradingDate/exitPrice/resultR`, engine tuning knobs on `EngineConfig`, and `BacktestTrade/BacktestStats/BacktestResult`.
## Integration follow-ups (from agent D)
- Demo seed trades (lib/demo/seed.ts) use ET-looking times but default tz is America/Denver → shift seed times or interpret in ET.
- Demo replay day (2026-11-03) vs seed trade dates are out of sync → align seed trades to fixture days so adherence shows matches.
