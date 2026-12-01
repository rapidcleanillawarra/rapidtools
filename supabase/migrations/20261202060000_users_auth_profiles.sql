-- Link public.users to Supabase Auth (auth.users) and add structured profile fields + RLS.
create schema if not exists private;

alter table public.users
  alter column id set default gen_random_uuid(),
  add column if not exists auth_user_id uuid unique references auth.users(id) on delete set null,
  add column if not exists first_name text,
  add column if not exists last_name text,
  add column if not exists legacy_firebase_uid text;

-- Link existing public.users rows to auth.users by email.
update public.users u
set
  auth_user_id = au.id,
  updated_at = now()
from auth.users au
where lower(trim(u.email)) = lower(trim(au.email))
  and u.auth_user_id is distinct from au.id;

-- Backfill public.users rows for any auth.users accounts not yet present.
insert into public.users (id, auth_user_id, email, full_name)
select
  gen_random_uuid(),
  au.id,
  au.email,
  coalesce(
    nullif(trim(au.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(au.raw_user_meta_data ->> 'display_name'), ''),
    ''
  )
from auth.users au
where not exists (
  select 1
  from public.users u
  where u.auth_user_id = au.id
     or lower(trim(u.email)) = lower(trim(au.email))
);

-- Populate first_name / last_name from existing full_name where not yet set.
update public.users
set
  first_name = case
    when position(' ' in trim(full_name)) > 0
      then split_part(trim(full_name), ' ', 1)
    else trim(full_name)
  end,
  last_name = case
    when position(' ' in trim(full_name)) > 0
      then trim(substring(trim(full_name) from position(' ' in trim(full_name)) + 1))
    else ''
  end
where first_name is null
  and trim(coalesce(full_name, '')) <> '';

-- Keep full_name and updated_at synchronized on insert/update.
create or replace function private.sync_public_user_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  combined_name text;
begin
  if new.first_name is not null or new.last_name is not null then
    combined_name := trim(concat_ws(' ', nullif(trim(coalesce(new.first_name, '')), ''), nullif(trim(coalesce(new.last_name, '')), '')));
    if combined_name <> '' then
      new.full_name := combined_name;
    end if;
  end if;

  if new.full_name is null then
    new.full_name := '';
  end if;

  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.sync_public_user_fields() from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'trg_sync_public_user_fields'
      and tgrelid = 'public.users'::regclass
  ) then
    create trigger trg_sync_public_user_fields
      before insert or update on public.users
      for each row
      execute function private.sync_public_user_fields();
  end if;
end $$;

-- Automatically create or link a public.users row when a new auth.users record is created.
create or replace function private.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  meta_name text;
  existing_id uuid;
begin
  meta_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
    ''
  );

  select u.id
    into existing_id
  from public.users u
  where u.auth_user_id = new.id
     or lower(trim(u.email)) = lower(trim(new.email))
  limit 1;

  if existing_id is not null then
    update public.users
    set
      auth_user_id = coalesce(auth_user_id, new.id),
      updated_at = now()
    where id = existing_id;
  else
    insert into public.users (id, auth_user_id, email, full_name)
    values (gen_random_uuid(), new.id, new.email, meta_name);
  end if;

  return new;
end;
$$;

revoke all on function private.handle_new_auth_user() from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'on_auth_user_created_public_users'
      and tgrelid = 'auth.users'::regclass
  ) then
    create trigger on_auth_user_created_public_users
      after insert on auth.users
      for each row
      execute function private.handle_new_auth_user();
  end if;
end $$;

-- RLS policies for public.users
alter table public.users enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'users' and policyname = 'users_select_authenticated'
  ) then
    create policy "users_select_authenticated"
      on public.users
      for select
      to authenticated
      using (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'users' and policyname = 'users_insert_own'
  ) then
    create policy "users_insert_own"
      on public.users
      for insert
      to authenticated
      with check ((select auth.uid()) = auth_user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'users' and policyname = 'users_update_own'
  ) then
    create policy "users_update_own"
      on public.users
      for update
      to authenticated
      using ((select auth.uid()) = auth_user_id)
      with check ((select auth.uid()) = auth_user_id);
  end if;
end $$;
