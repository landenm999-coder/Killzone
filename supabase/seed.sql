-- Local development seed (`supabase db reset`). Production uses vault secrets set by hand (docs/SETUP.md).
-- Points the cron scanner at a dev server on the host machine.
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'kz_scan_url') then
    perform vault.create_secret('http://host.docker.internal:3000/api/scan', 'kz_scan_url', 'Killzone scanner endpoint (local dev)');
  end if;
  if not exists (select 1 from vault.secrets where name = 'kz_scan_secret') then
    perform vault.create_secret('local-dev-scan-secret', 'kz_scan_secret', 'Killzone scanner shared secret (local dev; match SCAN_SECRET in .env.local)');
  end if;
end $$;

-- A few delayed NQ=F / QQQ bars so /api/health has something to report before the first scan.
insert into public.bars (symbol, tf, t, o, h, l, c, v, quality)
select 'NQ=F', '1m', ts, 21000 + n, 21002 + n, 20998 + n, 21001 + n, 500, 'delayed'
from generate_series(0, 29) as n, lateral (select date_trunc('minute', now()) - make_interval(mins => 40 - n) as ts) x
on conflict do nothing;
insert into public.bars (symbol, tf, t, o, h, l, c, v, quality)
select 'QQQ', '1m', ts, 510 + n * 0.02, 510.05 + n * 0.02, 509.95 + n * 0.02, 510.02 + n * 0.02, 10000, 'realtime'
from generate_series(0, 39) as n, lateral (select date_trunc('minute', now()) - make_interval(mins => 40 - n) as ts) x
on conflict do nothing;
