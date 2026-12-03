-- Create payment_sessions table in Supabase (migrated from Firestore `payment_sessions`).
create schema if not exists private;

create table if not exists public.payment_sessions (
  id uuid primary key default gen_random_uuid(),
  session_id text not null unique,
  user_id uuid references auth.users(id) on delete set null,
  user_email text not null default '',
  performed_by_first_name text not null default '',
  performed_by_last_name text not null default '',
  payments jsonb not null default '[]'::jsonb
    check (jsonb_typeof(payments) = 'array' and jsonb_array_length(payments) > 0),
  total_amount numeric(12, 2) not null default 0,
  date_created timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists payment_sessions_user_id_date_created_idx
  on public.payment_sessions (user_id, date_created desc);

create or replace function private.touch_payment_sessions_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.touch_payment_sessions_updated_at() from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'trg_payment_sessions_updated_at'
      and tgrelid = 'public.payment_sessions'::regclass
  ) then
    create trigger trg_payment_sessions_updated_at
      before update on public.payment_sessions
      for each row
      execute function private.touch_payment_sessions_updated_at();
  end if;
end $$;

alter table public.payment_sessions enable row level security;

grant select, insert on public.payment_sessions to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'payment_sessions' and policyname = 'payment_sessions_select_own'
  ) then
    create policy "payment_sessions_select_own"
      on public.payment_sessions
      for select
      to authenticated
      using ((select auth.uid()) = user_id);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'payment_sessions' and policyname = 'payment_sessions_insert_own'
  ) then
    create policy "payment_sessions_insert_own"
      on public.payment_sessions
      for insert
      to authenticated
      with check ((select auth.uid()) = user_id);
  end if;
end $$;
