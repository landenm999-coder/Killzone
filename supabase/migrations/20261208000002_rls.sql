-- Row level security: every user table is owner-only. The scanner uses the service role (bypasses RLS).

alter table public.bars               enable row level security;
alter table public.setups             enable row level security;
alter table public.alerts             enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.accounts           enable row level security;
alter table public.trades             enable row level security;
alter table public.journal_days       enable row level security;
alter table public.settings           enable row level security;

-- bars: read-only for signed-in users; writes only via service role.
drop policy if exists bars_read on public.bars;
create policy bars_read on public.bars for select to authenticated using (true);

-- Owner-only CRUD on user tables. (select auth.uid()) is evaluated once per statement.
do $$
declare t text;
begin
  foreach t in array array['setups','alerts','push_subscriptions','accounts','trades','journal_days','settings'] loop
    execute format('drop policy if exists %I on public.%I', t || '_owner', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
      t || '_owner', t);
  end loop;
end $$;

-- Table privileges (Supabase grants these by default; explicit for clarity and for fresh databases).
grant select on public.bars to authenticated;
grant select, insert, update, delete on public.setups, public.alerts, public.push_subscriptions, public.accounts,
  public.trades, public.journal_days, public.settings to authenticated;
revoke all on public.bars, public.setups, public.alerts, public.push_subscriptions, public.accounts,
  public.trades, public.journal_days, public.settings from anon;
