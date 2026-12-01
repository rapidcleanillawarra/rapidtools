-- Create product_requests table in Supabase (migrated from Firestore `product_requests`).
create schema if not exists private;

create table if not exists public.product_requests (
  id uuid primary key default gen_random_uuid(),
  sku text not null,
  product_name text not null,
  brand text not null default '',
  primary_supplier text not null default '',
  category text,
  purchase_price numeric(12, 2) not null default 0,
  client_mup numeric(10, 4),
  retail_mup numeric(10, 4),
  client_price numeric(12, 2),
  list_price numeric(12, 2) default 0,
  rrp numeric(12, 2) default 0,
  tax_included boolean not null default false,
  approved boolean not null default false,
  status text not null default 'request'
    check (status in ('request', 'approved', 'rejected', 'delete', 'product_created')),
  date_created timestamptz not null default now(),
  product_creation_date timestamptz,
  requestor_uid uuid references auth.users(id) on delete set null,
  requestor_email text not null default '',
  requestor_first_name text not null default '',
  requestor_last_name text not null default '',
  approved_by text,
  approved_by_email text,
  inventory_id text,
  product_already_existed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists product_requests_status_idx
  on public.product_requests (status);

create index if not exists product_requests_sku_idx
  on public.product_requests (sku);

create index if not exists product_requests_requestor_uid_idx
  on public.product_requests (requestor_uid);

create index if not exists product_requests_date_created_idx
  on public.product_requests (date_created desc);

create or replace function private.touch_product_requests_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function private.touch_product_requests_updated_at() from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgname = 'trg_product_requests_updated_at'
      and tgrelid = 'public.product_requests'::regclass
  ) then
    create trigger trg_product_requests_updated_at
      before update on public.product_requests
      for each row
      execute function private.touch_product_requests_updated_at();
  end if;
end $$;

alter table public.product_requests enable row level security;

grant select, insert, update on public.product_requests to authenticated;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'product_requests' and policyname = 'product_requests_select_authenticated'
  ) then
    create policy "product_requests_select_authenticated"
      on public.product_requests
      for select
      to authenticated
      using (true);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'product_requests' and policyname = 'product_requests_insert_authenticated'
  ) then
    create policy "product_requests_insert_authenticated"
      on public.product_requests
      for insert
      to authenticated
      with check (requestor_uid is null or (select auth.uid()) = requestor_uid);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'product_requests' and policyname = 'product_requests_update_authenticated'
  ) then
    create policy "product_requests_update_authenticated"
      on public.product_requests
      for update
      to authenticated
      using (true)
      with check (true);
  end if;
end $$;
