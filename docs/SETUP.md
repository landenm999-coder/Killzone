# Going live

Killzone runs in **demo mode** with no configuration: `npm run dev` replays fixture days, setups form live, alerts fire, and all data stays in the browser. These steps switch it to real data, sign-in, background scanning and phone push. Everything below fits the free tiers (Vercel Hobby, Supabase Free, Finnhub Free).

Time: about 30 minutes.

## 0. Prerequisites

- Node 20+ and this repo (`npm install` already done at the root).
- Accounts: GitHub, Vercel, Supabase, Finnhub (optional).
- Supabase CLI: `npx supabase --version` (no global install needed).

## 1. Supabase project

1. supabase.com → New project. Region close to you (e.g. `us-west-1` / `us-east-1`). Save the database password.
2. Project Settings → API. Copy:
   - Project URL → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon` / publishable key → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `service_role` / secret key → `SUPABASE_SERVICE_ROLE_KEY` (server only)
3. Database → Extensions: enable **pg_cron** and **pg_net** (the migration also tries `create extension`, enabling them in the dashboard first avoids permission surprises).

## 2. Run the migrations

From the repo root:

```bash
npx supabase login
npx supabase link --project-ref <project-ref>        # the id in your project URL
npx supabase db push                                  # applies supabase/migrations/*
```

No CLI? Paste each file in `supabase/migrations/` (in filename order) into Dashboard → SQL Editor and run it.

What they create: tables (`bars`, `setups`, `alerts`, `push_subscriptions`, `accounts`, `trades`, `journal_days`, `settings`), owner-only RLS on every user table, Realtime on `alerts`, the private `screenshots` storage bucket with per-user folder policies, a trigger that creates your settings row and a Paper account on sign-up, the `kz_bars` RPC, and the `kz-scan` (every minute) and `kz-retention` (daily) cron jobs.

Check: Dashboard → Database → Cron Jobs shows `kz-scan` and `kz-retention`.

## 3. Secrets

```bash
openssl rand -hex 32                 # → SCAN_SECRET
npx web-push generate-vapid-keys     # → NEXT_PUBLIC_VAPID_PUBLIC_KEY (Public Key) + VAPID_PRIVATE_KEY (Private Key)
```

## 4. Deploy to Vercel

1. Push the repo to GitHub. Vercel → Add New → Project → import it.
2. **Root Directory: `apps/web`**. Framework: Next.js. Leave the build command default. Vercel installs from the monorepo root automatically (npm workspaces).
3. Environment Variables (Production + Preview), from `apps/web/.env.example`:

   | Key | Value |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | step 1 |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | step 1 |
   | `SUPABASE_SERVICE_ROLE_KEY` | step 1 (server only) |
   | `SCAN_SECRET` | step 3 |
   | `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | step 3 |
   | `VAPID_PRIVATE_KEY` | step 3 |
   | `VAPID_SUBJECT` | `mailto:<your email>` |

4. Deploy. Note the production URL, e.g. `https://killzone-xyz.vercel.app`.

## 5. Auth (magic link)

Supabase → Authentication → URL Configuration:
- Site URL: `https://<your-app>.vercel.app`
- Redirect URLs: add `https://<your-app>.vercel.app/api/auth/callback` (and `http://localhost:3000/api/auth/callback` for local dev).

Authentication → Providers → Email: enabled. Optional but recommended after your first sign-in: Authentication → Settings → disable "Allow new users to sign up" so nobody else can create an account.

Open `https://<your-app>.vercel.app/sign-in`, enter your email, click the link. Your settings row and Paper account are created automatically.

## 6. Point the scanner at the app

Supabase → SQL Editor:

```sql
select vault.create_secret('https://<your-app>.vercel.app/api/scan', 'kz_scan_url');
select vault.create_secret('<SCAN_SECRET from step 3>', 'kz_scan_secret');
```

(To change one later: `select vault.update_secret((select id from vault.secrets where name = 'kz_scan_url'), 'https://new-url/api/scan');`)

Verify by hand:

```bash
curl -s -X POST https://<your-app>.vercel.app/api/scan \
  -H "x-scan-secret: $SCAN_SECRET" -H 'content-type: application/json' -d '{"force":true}'
# → {"ok":true,"newAlerts":0,"pushed":0,"ms":1834,"timings":{...},"feeds":[...]}
curl -s https://<your-app>.vercel.app/api/health
# → feeds NQ=F / ES=F (delayed, ~10–12 min lag), QQQ / SPY (realtime, ~1 min lag in market hours)
```

The first scan backfills ~10 days of 1m bars and may take longer than later ones; if it times out, run the curl again (it resumes from what was stored). The cron job only calls the app Sun 18:00 ET → Fri 17:15 ET, skipping the daily 17:00–18:00 halt. Watch runs in Database → Cron Jobs → `kz-scan` → History, and responses in `select * from net._http_response order by created desc limit 20;`.

## 7. Phone (Samsung S23, Chrome)

1. Open the app URL in Chrome, sign in.
2. Chrome menu → **Add to Home screen** → Install.
3. Open Killzone from the home screen → Account → Notifications → turn push on → allow. Tap "Send test".
4. Android: Settings → Apps → Chrome (and Killzone) → Notifications allowed; Battery → Unrestricted, so pushes arrive with the screen off.

Repeat step 3 on the PC browser if you want desktop notifications too. Each device is its own subscription.

## 8. Live ticks (optional, free)

finnhub.io → Register → copy the API key → Killzone → Account → Data sources → Finnhub key. With the desk open, QQQ/SPY trades stream over a WebSocket in the browser and the last NQ/ES candle (synthetic, labelled) moves tick by tick. Without a key the desk polls `/api/bars` every 15 s.

## Local development against Supabase

```bash
cp apps/web/.env.example apps/web/.env.local   # fill in the values
npm run dev                                    # http://localhost:3000
```

Local Supabase instead of a cloud project: `npx supabase start` (Docker), then use the printed API URL / anon / service_role keys; `supabase/seed.sql` points the cron job at `http://host.docker.internal:3000/api/scan` with secret `local-dev-scan-secret` (set `SCAN_SECRET=local-dev-scan-secret`).

## Limits and what to watch

- **Yahoo** is unofficial and may rate-limit or block cloud IPs (HTTP 429/403). The provider retries the second host; `/api/health` shows lag per feed. If futures lag grows past ~15 min during the session, Yahoo is blocking the Vercel region — redeploy to another region (Project → Settings → Functions) or lower the poll rate.
- **Vercel Hobby**: functions are capped at 10 s here (`maxDuration = 10`); a warm scan takes ~1–3 s. 1,440 scan invocations/day are well inside the free allowance.
- **Supabase Free**: 500 MB database (bars are pruned after 45 days, alerts after 90), 1 GB storage for screenshots (uploads limited to 10 MB each), projects pause after 7 days without activity — the every-minute cron keeps it active during the week; if it pauses over a long break, restore it from the dashboard.
- **Data honesty**: futures bars are ~10 min delayed; NY-session detection uses synthetic NQ/ES (QQQ/SPY × rolling ratio) and is re-confirmed on delayed bars. Every bar, setup and alert carries its quality.
