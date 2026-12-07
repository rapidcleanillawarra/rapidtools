-- Add RLS policies and grants for orders_past_due_accounts_* tables
-- so authenticated RapidTools users can read and write records when using
-- the publishable/anon key with Supabase Auth.

-- 1. orders_past_due_accounts_invoice_tracking
do $$
begin
  if to_regclass('public.orders_past_due_accounts_invoice_tracking') is not null then
    alter table public.orders_past_due_accounts_invoice_tracking enable row level security;
    grant select, insert, update on public.orders_past_due_accounts_invoice_tracking to authenticated;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_invoice_tracking'
        and policyname = 'orders_past_due_accounts_invoice_tracking_select_authenticated'
    ) then
      create policy "orders_past_due_accounts_invoice_tracking_select_authenticated"
        on public.orders_past_due_accounts_invoice_tracking
        for select
        to authenticated
        using (true);
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_invoice_tracking'
        and policyname = 'orders_past_due_accounts_invoice_tracking_insert_authenticated'
    ) then
      create policy "orders_past_due_accounts_invoice_tracking_insert_authenticated"
        on public.orders_past_due_accounts_invoice_tracking
        for insert
        to authenticated
        with check (true);
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_invoice_tracking'
        and policyname = 'orders_past_due_accounts_invoice_tracking_update_authenticated'
    ) then
      create policy "orders_past_due_accounts_invoice_tracking_update_authenticated"
        on public.orders_past_due_accounts_invoice_tracking
        for update
        to authenticated
        using (true)
        with check (true);
    end if;
  end if;
end $$;

-- 2. orders_past_due_accounts_order_notes
do $$
begin
  if to_regclass('public.orders_past_due_accounts_order_notes') is not null then
    alter table public.orders_past_due_accounts_order_notes enable row level security;
    grant select, insert, update on public.orders_past_due_accounts_order_notes to authenticated;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_order_notes'
        and policyname = 'orders_past_due_accounts_order_notes_select_authenticated'
    ) then
      create policy "orders_past_due_accounts_order_notes_select_authenticated"
        on public.orders_past_due_accounts_order_notes
        for select
        to authenticated
        using (true);
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_order_notes'
        and policyname = 'orders_past_due_accounts_order_notes_insert_authenticated'
    ) then
      create policy "orders_past_due_accounts_order_notes_insert_authenticated"
        on public.orders_past_due_accounts_order_notes
        for insert
        to authenticated
        with check (
          lower(trim(created_by)) = lower(trim((select auth.jwt() ->> 'email')))
        );
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_order_notes'
        and policyname = 'orders_past_due_accounts_order_notes_update_authenticated'
    ) then
      create policy "orders_past_due_accounts_order_notes_update_authenticated"
        on public.orders_past_due_accounts_order_notes
        for update
        to authenticated
        using (
          lower(trim(created_by)) = lower(trim((select auth.jwt() ->> 'email')))
        )
        with check (
          lower(trim(created_by)) = lower(trim((select auth.jwt() ->> 'email')))
        );
    end if;
  end if;
end $$;

-- 3. orders_past_due_accounts_order_note_views
do $$
begin
  if to_regclass('public.orders_past_due_accounts_order_note_views') is not null then
    alter table public.orders_past_due_accounts_order_note_views enable row level security;
    grant select, insert on public.orders_past_due_accounts_order_note_views to authenticated;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_order_note_views'
        and policyname = 'orders_past_due_accounts_order_note_views_select_own'
    ) then
      create policy "orders_past_due_accounts_order_note_views_select_own"
        on public.orders_past_due_accounts_order_note_views
        for select
        to authenticated
        using (
          lower(trim(user_email)) = lower(trim((select auth.jwt() ->> 'email')))
        );
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_order_note_views'
        and policyname = 'orders_past_due_accounts_order_note_views_insert_own'
    ) then
      create policy "orders_past_due_accounts_order_note_views_insert_own"
        on public.orders_past_due_accounts_order_note_views
        for insert
        to authenticated
        with check (
          lower(trim(user_email)) = lower(trim((select auth.jwt() ->> 'email')))
        );
    end if;
  end if;
end $$;

-- 4. orders_past_due_accounts_email_settings
do $$
begin
  if to_regclass('public.orders_past_due_accounts_email_settings') is not null then
    alter table public.orders_past_due_accounts_email_settings enable row level security;
    grant select, insert, update on public.orders_past_due_accounts_email_settings to authenticated;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_email_settings'
        and policyname = 'orders_past_due_accounts_email_settings_select_authenticated'
    ) then
      create policy "orders_past_due_accounts_email_settings_select_authenticated"
        on public.orders_past_due_accounts_email_settings
        for select
        to authenticated
        using (
          coalesce(is_global, false) = true
          or lower(trim(user_email)) = lower(trim((select auth.jwt() ->> 'email')))
        );
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_email_settings'
        and policyname = 'orders_past_due_accounts_email_settings_insert_own'
    ) then
      create policy "orders_past_due_accounts_email_settings_insert_own"
        on public.orders_past_due_accounts_email_settings
        for insert
        to authenticated
        with check (
          coalesce(is_global, false) = false
          and lower(trim(user_email)) = lower(trim((select auth.jwt() ->> 'email')))
        );
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_email_settings'
        and policyname = 'orders_past_due_accounts_email_settings_update_own'
    ) then
      create policy "orders_past_due_accounts_email_settings_update_own"
        on public.orders_past_due_accounts_email_settings
        for update
        to authenticated
        using (
          coalesce(is_global, false) = false
          and lower(trim(user_email)) = lower(trim((select auth.jwt() ->> 'email')))
        )
        with check (
          coalesce(is_global, false) = false
          and lower(trim(user_email)) = lower(trim((select auth.jwt() ->> 'email')))
        );
    end if;
  end if;
end $$;

-- 5. orders_past_due_accounts_assignments
do $$
begin
  if to_regclass('public.orders_past_due_accounts_assignments') is not null then
    alter table public.orders_past_due_accounts_assignments enable row level security;
    grant select, insert, update on public.orders_past_due_accounts_assignments to authenticated;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_assignments'
        and policyname = 'orders_past_due_accounts_assignments_select_authenticated'
    ) then
      create policy "orders_past_due_accounts_assignments_select_authenticated"
        on public.orders_past_due_accounts_assignments
        for select
        to authenticated
        using (true);
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_assignments'
        and policyname = 'orders_past_due_accounts_assignments_insert_authenticated'
    ) then
      create policy "orders_past_due_accounts_assignments_insert_authenticated"
        on public.orders_past_due_accounts_assignments
        for insert
        to authenticated
        with check (true);
    end if;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'orders_past_due_accounts_assignments'
        and policyname = 'orders_past_due_accounts_assignments_update_authenticated'
    ) then
      create policy "orders_past_due_accounts_assignments_update_authenticated"
        on public.orders_past_due_accounts_assignments
        for update
        to authenticated
        using (true)
        with check (true);
    end if;
  end if;
end $$;
