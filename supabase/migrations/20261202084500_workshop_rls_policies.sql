-- Add RLS policies for public.workshop and public.workshop_overdue_settings
-- so authenticated RapidTools users (and public workshop-tag/print reads) can access workshop rows
-- when using the publishable/anon key instead of service_role.

alter table public.workshop enable row level security;
grant select on public.workshop to anon, authenticated;
grant insert, update, delete on public.workshop to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'workshop' and policyname = 'workshop_select_public'
  ) then
    create policy "workshop_select_public"
      on public.workshop
      for select
      to anon, authenticated
      using (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'workshop' and policyname = 'workshop_insert_authenticated'
  ) then
    create policy "workshop_insert_authenticated"
      on public.workshop
      for insert
      to authenticated
      with check (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'workshop' and policyname = 'workshop_update_authenticated'
  ) then
    create policy "workshop_update_authenticated"
      on public.workshop
      for update
      to authenticated
      using (true)
      with check (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'workshop' and policyname = 'workshop_delete_authenticated'
  ) then
    create policy "workshop_delete_authenticated"
      on public.workshop
      for delete
      to authenticated
      using (true);
  end if;
end $$;

alter table public.workshop_overdue_settings enable row level security;
grant select, insert, update, delete on public.workshop_overdue_settings to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'workshop_overdue_settings' and policyname = 'workshop_overdue_settings_authenticated_all'
  ) then
    create policy "workshop_overdue_settings_authenticated_all"
      on public.workshop_overdue_settings
      for all
      to authenticated
      using (true)
      with check (true);
  end if;
end $$;
