-- =============================================================================
-- Migration 002: Admin authorisation and Row Level Security
-- =============================================================================
-- Access model
--   * Exactly ONE administrator. Their auth.users id is registered in
--     public.admin_users (enforced by a unique index on a constant).
--   * public.is_admin() is the single authorisation check used by every policy.
--   * The anon role has no access to any table.
--   * Authenticated users who are NOT the admin see nothing (RLS returns zero rows).
--   * No DELETE privileges are granted on any table; history is retained.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- admin_users
-- -----------------------------------------------------------------------------
create table public.admin_users (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

comment on table public.admin_users is 'The single authorised administrator. Insert the row manually via the SQL editor (see README).';

-- Enforce a single administrator account.
create unique index admin_users_single_admin_idx on public.admin_users ((true));

-- -----------------------------------------------------------------------------
-- is_admin(): SECURITY DEFINER so it can read admin_users regardless of RLS.
-- -----------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admin_users au where au.user_id = auth.uid()
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- -----------------------------------------------------------------------------
-- Baseline privileges: remove everything from anon / authenticated first.
-- -----------------------------------------------------------------------------
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;

alter default privileges in schema public revoke all on tables    from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke all on functions from anon;

-- Authenticated users get table privileges; RLS restricts rows to the admin.
grant select                 on public.admin_users          to authenticated;
grant select, insert, update on public.beneficiaries        to authenticated;
grant select, insert, update on public.lottery_draws        to authenticated;
grant select, insert, update on public.lottery_selections   to authenticated;
grant select, insert, update on public.ration_distributions to authenticated;
grant select, insert         on public.audit_logs           to authenticated;
grant usage on sequence public.beneficiary_code_seq to authenticated;

-- -----------------------------------------------------------------------------
-- Enable RLS on every table.
-- -----------------------------------------------------------------------------
alter table public.admin_users          enable row level security;
alter table public.beneficiaries        enable row level security;
alter table public.lottery_draws        enable row level security;
alter table public.lottery_selections   enable row level security;
alter table public.ration_distributions enable row level security;
alter table public.audit_logs           enable row level security;


-- -----------------------------------------------------------------------------
-- Policies
-- -----------------------------------------------------------------------------

-- admin_users: a signed-in user may only check whether THEY are the admin.
create policy "admin_users: read own row"
  on public.admin_users for select
  to authenticated
  using (user_id = (select auth.uid()));

-- beneficiaries
create policy "beneficiaries: admin select"
  on public.beneficiaries for select to authenticated
  using ((select public.is_admin()));

create policy "beneficiaries: admin insert"
  on public.beneficiaries for insert to authenticated
  with check ((select public.is_admin()));

create policy "beneficiaries: admin update"
  on public.beneficiaries for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- lottery_draws
create policy "lottery_draws: admin select"
  on public.lottery_draws for select to authenticated
  using ((select public.is_admin()));

create policy "lottery_draws: admin insert"
  on public.lottery_draws for insert to authenticated
  with check ((select public.is_admin()));

create policy "lottery_draws: admin update"
  on public.lottery_draws for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- lottery_selections
create policy "lottery_selections: admin select"
  on public.lottery_selections for select to authenticated
  using ((select public.is_admin()));

create policy "lottery_selections: admin insert"
  on public.lottery_selections for insert to authenticated
  with check ((select public.is_admin()));

create policy "lottery_selections: admin update"
  on public.lottery_selections for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- ration_distributions
create policy "ration_distributions: admin select"
  on public.ration_distributions for select to authenticated
  using ((select public.is_admin()));

create policy "ration_distributions: admin insert"
  on public.ration_distributions for insert to authenticated
  with check ((select public.is_admin()));

create policy "ration_distributions: admin update"
  on public.ration_distributions for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- audit_logs: admin may read and append; the admin_id must be themselves.
create policy "audit_logs: admin select"
  on public.audit_logs for select to authenticated
  using ((select public.is_admin()));

create policy "audit_logs: admin insert"
  on public.audit_logs for insert to authenticated
  with check ((select public.is_admin()) and admin_id = (select auth.uid()));
