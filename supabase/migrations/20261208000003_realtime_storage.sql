-- Realtime on alerts (the desk listens for INSERTs; RLS still applies to what each client receives).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'alerts'
    ) then
      alter publication supabase_realtime add table public.alerts;
    end if;
  else
    create publication supabase_realtime for table public.alerts;
  end if;
end $$;

-- Private screenshots bucket: objects live under '<user id>/<file>'.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('screenshots', 'screenshots', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists screenshots_owner_select on storage.objects;
drop policy if exists screenshots_owner_insert on storage.objects;
drop policy if exists screenshots_owner_update on storage.objects;
drop policy if exists screenshots_owner_delete on storage.objects;

create policy screenshots_owner_select on storage.objects for select to authenticated
  using (bucket_id = 'screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy screenshots_owner_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy screenshots_owner_update on storage.objects for update to authenticated
  using (bucket_id = 'screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy screenshots_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'screenshots' and (storage.foldername(name))[1] = (select auth.uid())::text);
