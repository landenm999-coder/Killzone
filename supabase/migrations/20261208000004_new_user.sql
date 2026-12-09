-- New users get a settings row (defaults are merged in the app) and a paper account.
create or replace function public.kz_handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.settings (user_id, active_account_id) values (new.id, 'paper') on conflict (user_id) do nothing;
  insert into public.accounts (user_id, id, name, kind, broker, rules, start_balance)
  values (new.id, 'paper', 'Paper', 'paper', 'paper', '{"preset":"custom","dailyLossLimit":1000,"drawdownMode":"none"}'::jsonb, 50000)
  on conflict (user_id, id) do nothing;
  return new;
end $$;
revoke execute on function public.kz_handle_new_user() from public, anon, authenticated;

drop trigger if exists kz_on_auth_user_created on auth.users;
create trigger kz_on_auth_user_created after insert on auth.users
  for each row execute function public.kz_handle_new_user();

-- Backfill users that signed up before this migration.
insert into public.settings (user_id, active_account_id) select id, 'paper' from auth.users on conflict (user_id) do nothing;
insert into public.accounts (user_id, id, name, kind, broker, rules, start_balance)
select id, 'paper', 'Paper', 'paper', 'paper', '{"preset":"custom","dailyLossLimit":1000,"drawdownMode":"none"}'::jsonb, 50000
from auth.users on conflict (user_id, id) do nothing;
