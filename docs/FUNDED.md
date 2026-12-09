# From paper to a funded account

How Killzone goes from paper trading to a prop-firm futures account without a rewrite. Today the
app runs on the journal (PaperBroker) and synthetic/delayed data. A funded account plugs in through
one `BrokerAdapter` (`packages/broker`) and one `MarketDataProvider`; nothing else in the app changes.

Status at time of writing:

| Piece | State |
|---|---|
| Prop-firm risk engine + presets (`computeRiskStatus`, `RISK_PRESETS`) | Done, tested. Drives `/account` today. |
| PaperBroker (journal-backed) | Done, tested. |
| ProjectX adapter (TopstepX and other ProjectX firms) | Skeleton: fully typed REST + SignalR, network **off** by default, unverified against the live API. |
| Tradovate adapter | Interface only (throws `NOT_IMPLEMENTED`). |
| Rithmic | Not planned (needs a paid conformance test). |
| Order entry UI (confirm dialog) | Not built. The adapter gate is in place; the UI comes last. |

---

## 1. Practise the firm's rules on paper first

1. **Account → Accounts → Add account.** Pick the preset for the evaluation you plan to buy
   (e.g. *Topstep 50K Combine*, *Apex 50K Evaluation*) as an **evaluation** account. Keep it
   `broker: none`.
2. Set it **active**. Log your paper trades against it (the trade form's account field, or leave
   trades unassigned while it is the default). The risk panel now shows that firm's daily loss,
   drawdown floor, profit target and consistency against your real paper results.
3. Run it for a few weeks. If the paper account would have failed the drawdown or broken
   consistency, that is the cheapest lesson you will get.

Preset numbers live in `packages/broker/src/presets.ts` and are **values as of writing — verify
with your firm**. Every field is editable per account.

## 2. Choose a firm whose platform has an API

The app can only connect to a platform that exposes an API to *you*:

| Platform | Firms (verify) | API for retail traders | Killzone |
|---|---|---|---|
| **ProjectX** (TopstepX) | Topstep, other ProjectX-based firms | Yes. API key from the platform settings (a paid add-on on some firms). | Adapter skeleton ready |
| Tradovate | Apex, Topstep (legacy), others | Exists, but needs a Tradovate API add-on, and many firms block API access on their accounts | Stub |
| Rithmic | Apex, Topstep, others | R\|Protocol requires conformance testing | Not planned |

The lowest-friction path is **Topstep on TopstepX (ProjectX)**. Before paying for an evaluation, ask
the firm in writing: *"Can I use the ProjectX Gateway API with my username and API key on this
account type, for reading account data and manually confirmed orders?"*

## 3. Credentials: what goes where

Credentials are **server-only**. They never go in the browser, in `settings`, or in Supabase rows.

| Variable (Vercel → Project → Settings → Environment Variables) | Value |
|---|---|
| `PROJECTX_USERNAME` | Your ProjectX / TopstepX login name |
| `PROJECTX_API_KEY` | The API key from the platform's settings page |
| `PROJECTX_ENV` | `topstepx` (default) or `demo` |
| `PROJECTX_API_URL`, `PROJECTX_RTC_URL` | Only for a ProjectX firm other than TopstepX (their gateway hosts) |
| `PROJECTX_LIVE` | `1` only on a live-funded account with a live data subscription; omit for evaluations |
| `KZ_BROKER_NETWORK` | `1` to allow the adapter to make network calls. **Anything else = off.** |

`projectXConfigFromEnv(process.env)` reads these. With `KZ_BROKER_NETWORK` unset, every call
throws `NETWORK_DISABLED` before a request is built (covered by tests).

Then in the app: **Account → Accounts → Add account**, choose the firm preset, set kind
`evaluation` or `funded`, broker `projectx`, and the firm's account id (shown after connecting:
the adapter's `getAccounts()` lists them).

## 4. How real-time data replaces synthetic

SPEC §2: synthetic NQ/ES (QQQ/SPY × ratio) and Yahoo's 10-minute-delayed futures exist only because
real CME data is not free. A funded account includes real-time CME data on the firm's platform.

- `ProjectXAdapter.marketData` is a `MarketDataProvider` with `quality: 'realtime'` and
  `getBars('NQ=F' | 'ES=F', tf, from, to)` backed by `History/retrieveBars`.
- `ProjectXAdapter.subscribeTicks(['NQ','ES'], onTick)` streams ticks from the SignalR market hub;
  `createBarBuilder()` folds them into live 1m bars tagged `realtime`.
- Wiring (agent B's data layer): when a connected broker provides `marketData`, the server scanner
  and the live desk use it for NQ/ES **instead of** the Yahoo-delayed + synthetic merge. Setups are
  then tagged `realtime`, so the delayed re-confirmation step is skipped. Session levels keep
  working unchanged because they come from the same bars.
- Data licensing: the firm's data is licensed for *your* display. Keep it to your own session; the
  app is single-user by design.

Requires `@microsoft/signalr` (not installed in this build; see §8). REST history works without it.

## 5. How fills auto-journal

1. The adapter reads fills: `getFills(accountId, since)` (REST `Trade/search`) or the user hub's
   `GatewayUserTrade` events in real time.
2. `fillsToTrades(fills, { accountId, timezone })` pairs fills FIFO into round trips (partials
   split, fees allocated by quantity) and produces journal `Trade` rows with `source: 'broker'` and
   **stable ids** (`brk:<entryFill>:<exitFill>:<qty>`).
3. The server calls `importTrades(trades)`, which skips ids it already has. Re-running a sync is
   always safe.
4. You then add the human parts in the journal: setup tag, mistakes, rating, notes, screenshots.
   The analytics' model-adherence view links broker trades to detected setups by time and symbol.
5. Open quantity (unpaired fills) is returned separately and becomes a trade when it closes.

Suggested cadence: the existing minute scanner (`/api/scan`) calls `journalSince(accountId, lastSync)`
during the session; the desk also listens to the user hub while open.

## 6. Live risk from the firm

With a broker connected, `computeRiskStatus(account, trades, now, opts)` gets live inputs:

- `trades`: the auto-journaled broker trades for the account,
- `opts.unrealizedPnl`: from open positions × live price (counts toward daily loss and an
  intraday-trailing drawdown, as Apex and Topstep do),
- `opts.openPositions`: from `getPositions()` (max contracts, flat-by).

The firm's own numbers are the authority. If the app and the firm disagree, the firm wins; fix
the preset.

## 7. The order-entry safety model

SPEC §1 rule 3: **alerts, not auto-trading.** The app never places an order on its own.

An order reaches the broker only if **all** of these are true, checked in this order:

1. `KZ_BROKER_NETWORK=1` on the server (otherwise `NETWORK_DISABLED`).
2. **Account → Broker → Order entry** is on (`settings.ui.orderEntry`, default off; otherwise
   `ORDER_ENTRY_DISABLED`).
3. The request carries `userConfirmed: true`, which only the confirm dialog's tap handler sets
   (checked at runtime too, not just by the type; otherwise `NOT_CONFIRMED`).
4. The pre-trade risk check passes (`preTradeCheck`): not failed, daily loss not hit, size within max
   contracts, before flat-by (otherwise `RISK_BLOCKED`).

What is deliberately **not** possible:
- No code path from an alert, setup stage change, scanner tick, push notification or keyboard
  shortcut to `placeOrder`. Alerts can *prefill* an order ticket; a human must tap Confirm.
- No retries, no queued orders, no orders from the server cron.
- Brackets are sent as server-side OCO brackets (stop + target), so a dropped connection still
  leaves the position protected.

Planned UI (not built yet): an order ticket opened from a setup card (prefilled symbol, side, entry,
stop, target, size from the risk budget) → confirm dialog that restates the order in plain words and
the risk in dollars → `POST /api/broker/order` (server route, re-checks 1–4) → result toast.

## 8. Checklist to go live

1. Pass the evaluation on the firm's platform (manually, or with read-only sync on).
2. Confirm API access with the firm for your account type. Buy the API add-on if needed.
3. Add `@microsoft/signalr` to the web app (for real-time hubs) and wire `hubFactory`
   (snippet in `packages/broker/src/projectx/realtime.ts`).
4. Verify every `TODO(verify)` in `packages/broker/src/projectx/*` against
   https://gateway.docs.projectx.com — endpoint paths, enum values (order type, side, position
   type), contract-id symbol codes (`ENQ`, `EP`, `MNQ`, `MES`), hub event payloads, token lifetime.
5. Set the env vars (§3). Start with `PROJECTX_ENV=demo` if the firm offers a demo gateway.
6. Turn on `KZ_BROKER_NETWORK=1`. Check **Account → Broker** shows the accounts and balances.
7. Watch auto-journaled fills for a week with order entry **off**. Compare balance, drawdown and
   daily loss with the firm's dashboard every day.
8. Only then, if you want it, build and enable the order ticket (§7).
