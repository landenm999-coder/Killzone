# Legacy journal (port source)

`docs/legacy-journal.html` is the current single-file journal the user uses today (a Claude artifact). Agent D ports **all** of its behaviour into `/trades`, `/journal` and `/analytics`:

- trade model and P&L math (`calc`: point value `mult`, fees, R from stop, hold time from entry/exit time)
- stats: net, win rate W/L, profit factor, expectancy, avg win/loss, win÷loss ratio, largest win/loss, max drawdown, avg R, green days %, current/best/worst streak, avg hold
- equity curve with hover, daily P&L bars with hover, calendar with week totals and notes dot
- breakdowns: setup, symbol, time of day, weekday, long vs short, cost of mistakes
- trade table: search, setup filter, result filter (winners/losers/has mistake), sortable columns, detail view with prev/next, edit, delete with undo
- trade form: date, symbol, side, qty, entry, exit, entry/exit time, stop, fees, point value (auto for ES/MES/NQ/MNQ/YM/MYM/RTY/M2K/CL/MCL/GC/MGC), setup (datalist), mistakes chips, 1–5 rating, notes, screenshots
- daily journal: plan, review, mood chips, day trades, daily loss limit status
- TradingView Paper Trading CSV import (FIFO pairing of fills into round trips, dedupe by hash, futures point values) and the journal's own CSV export/import format
- account size → % return, daily max loss meter
- sample data loader for demo

The screenshot → trade AI reader used Claude inside the artifact; in this app it is optional and off unless an AI key is configured (leave a clean hook, no key needed to use the app). The user's existing data will come over through the CSV export/import, so the CSV formats must stay compatible.
