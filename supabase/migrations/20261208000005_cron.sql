-- Scanner schedule: pg_cron fires every minute; kz_scan_tick() only calls the app during CME futures hours
-- (Sun 18:00 ET → Fri 17:00 ET, daily halt 17:00–18:00 ET, +15 min grace for delayed bars).
-- The URL and shared secret live in Supabase Vault (set them once, see docs/SETUP.md):
--   select vault.create_secret('https://<your-app>.vercel.app/api/scan', 'kz_scan_url');
--   select vault.create_secret('<SCAN_SECRET>', 'kz_scan_secret');

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

create or replace function public.kz_scan_tick() returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  et     timestamp := (now() at time zone 'America/New_York');
  dow    int := extract(isodow from et)::int;           -- 1 = Mon … 7 = Sun
  mins   int := (extract(hour from et) * 60 + extract(minute from et))::int;
  v_url  text;
  v_key  text;
  req_id bigint;
begin
  if dow = 6 then return null; end if;                                    -- Saturday
  if dow = 7 and mins < 18 * 60 then return null; end if;                 -- Sunday before open
  if dow = 5 and mins >= 17 * 60 + 15 then return null; end if;           -- Friday after close
  if dow between 1 and 4 and mins >= 17 * 60 + 15 and mins < 18 * 60 then return null; end if; -- daily halt

  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'kz_scan_url' limit 1;
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'kz_scan_secret' limit 1;
  if v_url is null or v_key is null then
    raise warning 'kz_scan_tick: vault secrets kz_scan_url / kz_scan_secret are not set';
    return null;
  end if;

  select net.http_post(
    url := v_url,
    headers := jsonb_build_object('content-type', 'application/json', 'x-scan-secret', v_key),
    body := '{}'::jsonb,
    timeout_milliseconds := 15000
  ) into req_id;
  return req_id;
end $$;
revoke execute on function public.kz_scan_tick() from public, anon, authenticated;

-- (Re)schedule by name: cron.schedule upserts jobs with the same name.
select cron.schedule('kz-scan', '* * * * *', $$select public.kz_scan_tick()$$);

-- Housekeeping (free tier is 500 MB): keep 45 days of 1m bars, 90 days of alerts.
select cron.schedule('kz-retention', '17 9 * * *', $$
  delete from public.bars where tf = '1m' and t < now() - interval '45 days';
  delete from public.alerts where created_at < now() - interval '90 days';
$$);
