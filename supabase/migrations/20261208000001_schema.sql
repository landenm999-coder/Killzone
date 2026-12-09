-- Killzone schema (SPEC §5). All user tables carry user_id = auth.uid() and are protected by RLS (next migration).
-- Times are timestamptz; the app converts to/from epoch ms.

-- ───────────────────────── Market bars (shared, written by the scanner with the service role) ─────────────────────────
create table if not exists public.bars (
  symbol  text        not null,                       -- 'NQ=F' | 'ES=F' | 'QQQ' | 'SPY'
  tf      text        not null check (tf in ('1m','5m','15m','1h','4h','1d')),
  t       timestamptz not null,                       -- bar open time
  o       float8      not null,
  h       float8      not null,
  l       float8      not null,
  c       float8      not null,
  v       float8      not null default 0,
  quality text        not null check (quality in ('realtime','synthetic','delayed','replay')),
  primary key (symbol, tf, t)
);
comment on table public.bars is 'Cached market bars. Futures are delayed (~10 min); QQQ/SPY realtime. Synthetic bars are derived, not stored.';

-- ───────────────────────── Setups (engine output, per user) ─────────────────────────
create table if not exists public.setups (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id         text        not null,                    -- deterministic hash(root, direction, sweep level, sweep t)
  symbol     text        not null check (symbol in ('NQ','ES')),
  tf         text        not null,
  direction  text        not null check (direction in ('long','short')),
  stage      text        not null check (stage in ('swept','shifted','armed','triggered','won','lost','invalidated','expired')),
  score      int         not null default 0,
  quality    text        not null check (quality in ('realtime','synthetic','delayed','replay')),
  confirmed  boolean     not null default false,
  diverged   boolean     not null default false,
  payload    jsonb       not null,                    -- full @kz/core Setup
  created_at timestamptz not null default now(),      -- market time the setup started (sweep)
  updated_at timestamptz not null default now(),      -- market time of the last stage change
  primary key (user_id, id)
);
create index if not exists setups_user_created_idx on public.setups (user_id, created_at desc);
create index if not exists setups_user_stage_idx   on public.setups (user_id, stage);

-- ───────────────────────── Alerts (realtime) ─────────────────────────
create table if not exists public.alerts (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  key        text,                                    -- idempotency key, e.g. '<setupId>:armed'
  setup_id   text,
  kind       text        not null check (kind in ('sweep','shift','armed','trigger','outcome','invalidated','level','risk','system')),
  title      text        not null,
  body       text        not null default '',
  symbol     text,
  price      float8,
  quality    text        not null default 'delayed' check (quality in ('realtime','synthetic','delayed','replay')),
  t          timestamptz not null default now(),      -- market time of the event
  read_at    timestamptz,
  created_at timestamptz not null default now(),
  constraint alerts_user_key_unique unique (user_id, key)
);
create index if not exists alerts_user_t_idx on public.alerts (user_id, t desc);

-- ───────────────────────── Web Push subscriptions ─────────────────────────
create table if not exists public.push_subscriptions (
  id         uuid        primary key default gen_random_uuid(),
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint   text        not null unique,
  keys       jsonb       not null,                    -- { p256dh, auth }
  ua         text,
  created_at timestamptz not null default now()
);
create index if not exists push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- ───────────────────────── Accounts ─────────────────────────
create table if not exists public.accounts (
  user_id       uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id            text        not null,
  name          text        not null,
  kind          text        not null default 'paper' check (kind in ('paper','evaluation','funded')),
  broker        text        not null default 'none' check (broker in ('none','paper','projectx','tradovate','rithmic')),
  firm          text,
  rules         jsonb       not null default '{"preset":"custom","drawdownMode":"none"}'::jsonb,
  start_balance numeric     not null default 50000,
  created_at    timestamptz not null default now(),
  primary key (user_id, id)
);

-- ───────────────────────── Trades (P&L is computed, never stored) ─────────────────────────
create table if not exists public.trades (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id         text        not null,
  account_id text,
  date       date        not null,
  time       text,                                    -- HH:MM local
  exit_time  text,
  symbol     text        not null,
  side       text        not null check (side in ('Long','Short')),
  qty        numeric     not null check (qty > 0),
  entry      float8      not null,
  exit       float8      not null,
  stop       float8,
  fees       numeric,
  mult       numeric     not null,
  setup_id   text,
  setup_tag  text,
  mistakes   text[]      not null default '{}',
  rating     int         check (rating between 1 and 5),
  notes      text,
  imgs       text[]      not null default '{}',
  source     text        not null default 'manual' check (source in ('manual','screenshot','csv','broker','setup')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);
create index if not exists trades_user_date_idx on public.trades (user_id, date desc);

-- ───────────────────────── Journal days ─────────────────────────
create table if not exists public.journal_days (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  date    date not null,
  plan    text not null default '',
  review  text not null default '',
  mood    text[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (user_id, date)
);

-- ───────────────────────── Settings (one row per user; app merges defaults over missing keys) ─────────────────────────
create table if not exists public.settings (
  user_id           uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  engine            jsonb not null default '{}'::jsonb,
  notifications     jsonb not null default '{}'::jsonb,
  data              jsonb not null default '{}'::jsonb,
  risk              jsonb not null default '{}'::jsonb,
  ui                jsonb not null default '{}'::jsonb,
  active_account_id text,
  updated_at        timestamptz not null default now()
);

-- ───────────────────────── updated_at triggers ─────────────────────────
create or replace function public.kz_touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trades_touch on public.trades;
create trigger trades_touch before update on public.trades for each row execute function public.kz_touch_updated_at();
drop trigger if exists journal_touch on public.journal_days;
create trigger journal_touch before update on public.journal_days for each row execute function public.kz_touch_updated_at();
drop trigger if exists settings_touch on public.settings;
create trigger settings_touch before update on public.settings for each row execute function public.kz_touch_updated_at();

-- ───────────────────────── Bars RPC: one JSON payload (avoids the PostgREST row cap) ─────────────────────────
create or replace function public.kz_bars(p_symbol text, p_tf text, p_from timestamptz, p_to timestamptz)
returns jsonb
language sql stable security invoker set search_path = '' as $$
  select coalesce(
    jsonb_agg(jsonb_build_array((extract(epoch from b.t) * 1000)::bigint, b.o, b.h, b.l, b.c, b.v, b.quality) order by b.t),
    '[]'::jsonb)
  from public.bars b
  where b.symbol = p_symbol and b.tf = p_tf and b.t >= p_from and b.t < p_to;
$$;
revoke execute on function public.kz_bars(text, text, timestamptz, timestamptz) from public, anon;
grant execute on function public.kz_bars(text, text, timestamptz, timestamptz) to authenticated, service_role;
