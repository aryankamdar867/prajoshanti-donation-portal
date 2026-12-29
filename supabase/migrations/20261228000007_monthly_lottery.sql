-- =============================================================================
-- Migration 007: Monthly lottery (Phase 3)
-- =============================================================================
-- * ONE place defines the eligibility policy (section 1). The profile page,
--   dashboard, lottery preview and the lottery itself all use it.
-- * The lottery runs ONLY inside conduct_monthly_lottery(): admin-only,
--   server-side eligibility, cryptographically secure randomness (pgcrypto
--   gen_random_bytes), one atomic transaction, one lottery per month,
--   serialised against concurrent calls, idempotent per request id.
-- * Results are final: the API cannot insert, update or delete draws,
--   selections or eligibility snapshots, and triggers refuse any change to a
--   conducted lottery even from the SQL editor (only collection_status on a
--   selection may change, for ration collection in a later phase).
-- * Every lottery keeps a snapshot of who was eligible, in which priority and
--   at what age, plus each winner's ID and name as they were on the day, so
--   later edits to beneficiaries never change historical results.
-- * Existing RLS policies are unchanged; table privileges are tightened.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. ELIGIBILITY POLICY  (provisional — awaiting organisational approval)
-- -----------------------------------------------------------------------------
--   Eligible: registration_status = 'active' AND at least one of
--     Priority 1  has_disability = true
--     Priority 2  age in completed years on the lottery date >= 51 ("above 50")
--     Priority 3  husband_status in (widowed, divorced, separated, never_married)
--   A woman meeting several conditions is placed ONLY in the highest one.
--   NOT in Priority 3 unless approved: 'other' and the legacy 'deserted'.
--   Excluded statuses: pending_verification, inactive, rejected, archived.
--   Previous winners remain eligible (no repeat-selection rule yet).
--   Monthly target: 200 women. Change the values here, and only here.
-- -----------------------------------------------------------------------------
create or replace function public.lottery_policy()
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'version',                     '2026-12-provisional',
    'monthly_target',              200,
    'eligible_registration_status', 'active',
    'priority_2_min_age',          51,
    'priority_3_husband_statuses', jsonb_build_array('widowed', 'divorced', 'separated', 'never_married'),
    'previous_winners_eligible',   true
  );
$$;

comment on function public.lottery_policy() is
  'Single source of the lottery eligibility policy (provisional, pending organisational approval).';

-- Same signature as migration 004, so the beneficiary_eligibility view and the
-- dashboard pick up the policy automatically.
create or replace function public.beneficiary_priority_category(
  p_has_disability boolean,
  p_date_of_birth  date,
  p_husband_status public.husband_status_type,
  p_reference_date date
)
returns smallint
language sql
immutable
set search_path = ''
as $$
  select case
    when p_has_disability then 1
    when public.age_in_years(p_date_of_birth, p_reference_date)
           >= (public.lottery_policy() ->> 'priority_2_min_age')::integer then 2
    when (public.lottery_policy() -> 'priority_3_husband_statuses') ? p_husband_status::text then 3
    else null
  end::smallint;
$$;

-- Everyone eligible on a given date, with her single (highest) priority.
-- SECURITY INVOKER: RLS still decides what the caller can see.
create or replace function public.lottery_eligible_pool(p_reference_date date)
returns table (beneficiary_id uuid, priority_category smallint, age_years integer)
language sql
stable
security invoker
set search_path = ''
as $$
  select b.id, c.category, public.age_in_years(b.date_of_birth, p_reference_date)
    from public.beneficiaries b
   cross join lateral (
     select public.beneficiary_priority_category(
              b.has_disability, b.date_of_birth, b.husband_status, p_reference_date) as category
   ) c
   where b.registration_status::text = (public.lottery_policy() ->> 'eligible_registration_status')
     and c.category is not null;
$$;

revoke all on function public.lottery_eligible_pool(date) from public, anon;
grant execute on function public.lottery_eligible_pool(date) to authenticated;

-- How many places each priority gets: P1 first, then P2, then P3.
create or replace function public.lottery_allocation(p_p1 integer, p_p2 integer, p_p3 integer, p_target integer)
returns jsonb
language plpgsql
immutable
set search_path = ''
as $$
declare
  a1 integer := least(greatest(p_p1, 0), p_target);
  a2 integer := least(greatest(p_p2, 0), p_target - a1);
  a3 integer := least(greatest(p_p3, 0), p_target - a1 - a2);
begin
  return jsonb_build_object(
    '1', a1, '2', a2, '3', a3,
    'total', a1 + a2 + a3,
    'shortfall', p_target - (a1 + a2 + a3)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. Schema: snapshot columns and the eligibility snapshot table
-- -----------------------------------------------------------------------------
alter table public.lottery_draws
  add column if not exists lottery_date        date,
  add column if not exists request_id          uuid,
  add column if not exists conducted_by_email  text,
  add column if not exists policy_version      text,
  add column if not exists policy              jsonb,
  add column if not exists total_registered    integer,
  add column if not exists eligible_total      integer,
  add column if not exists eligible_priority_1 integer,
  add column if not exists eligible_priority_2 integer,
  add column if not exists eligible_priority_3 integer,
  add column if not exists selected_priority_1 integer,
  add column if not exists selected_priority_2 integer,
  add column if not exists selected_priority_3 integer,
  add column if not exists results_sha256      text;

create unique index if not exists lottery_draws_request_id_key
  on public.lottery_draws (request_id) where request_id is not null;

comment on column public.lottery_draws.lottery_date   is 'Date (IST) the lottery was conducted; ages are calculated on this date.';
comment on column public.lottery_draws.results_sha256 is 'SHA-256 over the ordered selections; lets anyone check results were not altered.';
comment on column public.lottery_draws.random_seed    is 'Unused: selection uses pgcrypto gen_random_bytes (no reproducible seed).';

alter table public.lottery_selections
  add column if not exists beneficiary_code    text,
  add column if not exists full_name_snapshot  text,
  add column if not exists age_at_draw         integer,
  add column if not exists selected_at         timestamptz;

comment on column public.lottery_selections.full_name_snapshot is 'Name on the lottery date. Later edits to the beneficiary do not change results.';

create table if not exists public.lottery_draw_eligibility (
  lottery_draw_id    uuid not null references public.lottery_draws (id) on delete restrict,
  beneficiary_id     uuid not null references public.beneficiaries (id) on delete restrict,
  priority_category  smallint not null check (priority_category between 1 and 3),
  age_at_draw        integer not null,
  selected           boolean not null,
  selection_order    integer,
  primary key (lottery_draw_id, beneficiary_id),
  constraint lottery_draw_eligibility_order check ((selected and selection_order > 0) or (not selected and selection_order is null))
);

comment on table public.lottery_draw_eligibility is
  'Immutable snapshot of every woman eligible for a lottery (selected or not), with her priority and age on the lottery date.';

create index if not exists lottery_selections_search_idx
  on public.lottery_selections (lottery_draw_id, priority_category, selection_order);

-- -----------------------------------------------------------------------------
-- 3. Results are final (triggers apply to every role, including the SQL editor)
-- -----------------------------------------------------------------------------
create or replace function public.lottery_draws_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    if new.draw_status <> 'draft' then
      raise exception 'Lotteries can only be created by conduct_monthly_lottery().' using errcode = 'P0001';
    end if;
    return new;
  end if;
  -- UPDATE: only the draft created inside conduct_monthly_lottery() may change, once.
  if old.draw_status <> 'draft' then
    raise exception 'Lottery results are final and cannot be changed.' using errcode = 'P0001';
  end if;
  if new.draw_year <> old.draw_year or new.draw_month <> old.draw_month or new.id <> old.id then
    raise exception 'Lottery results are final and cannot be changed.' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.lottery_children_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.draw_status_type;
begin
  if tg_op = 'INSERT' then
    select d.draw_status into v_status from public.lottery_draws d where d.id = new.lottery_draw_id;
    if v_status is distinct from 'draft' then
      raise exception 'Lottery results are final and cannot be changed.' using errcode = 'P0001';
    end if;
    return new;
  end if;
  -- UPDATE
  if tg_table_name = 'lottery_selections' then
    -- Only the ration collection status may change after the lottery.
    if (to_jsonb(new) - 'collection_status' - 'updated_at') = (to_jsonb(old) - 'collection_status' - 'updated_at') then
      return new;
    end if;
  end if;
  raise exception 'Lottery results are final and cannot be changed.' using errcode = 'P0001';
end;
$$;

drop trigger if exists lottery_draws_guard on public.lottery_draws;
create trigger lottery_draws_guard
  before insert or update on public.lottery_draws
  for each row execute function public.lottery_draws_guard();

drop trigger if exists lottery_selections_guard on public.lottery_selections;
create trigger lottery_selections_guard
  before insert or update on public.lottery_selections
  for each row execute function public.lottery_children_guard();

drop trigger if exists lottery_draw_eligibility_guard on public.lottery_draw_eligibility;
create trigger lottery_draw_eligibility_guard
  before insert or update on public.lottery_draw_eligibility
  for each row execute function public.lottery_children_guard();

drop trigger if exists lottery_draw_eligibility_prevent_delete on public.lottery_draw_eligibility;
create trigger lottery_draw_eligibility_prevent_delete
  before delete on public.lottery_draw_eligibility
  for each row execute function public.prevent_delete();

-- -----------------------------------------------------------------------------
-- 4. Privileges (existing RLS policies are kept; writes go through the function)
-- -----------------------------------------------------------------------------
revoke insert, update, delete on public.lottery_draws      from authenticated;
revoke insert, update, delete on public.lottery_selections from authenticated;

alter table public.lottery_draw_eligibility enable row level security;
revoke all on public.lottery_draw_eligibility from anon, authenticated;
grant select on public.lottery_draw_eligibility to authenticated;

create policy "lottery_draw_eligibility: admin select"
  on public.lottery_draw_eligibility for select to authenticated
  using ((select public.is_admin()));

-- -----------------------------------------------------------------------------
-- 5. conduct_monthly_lottery()
-- -----------------------------------------------------------------------------
-- Allowed months: the current month or the next month (IST). Past months and
-- months further ahead are refused so a lottery cannot be back-dated.
create or replace function public.lottery_month_allowed(p_year integer, p_month integer)
returns boolean
language sql
stable
set search_path = ''
as $$
  with t as (select date_trunc('month', public.today_ist()::timestamp)::date as this_month)
  select case
           when p_year is null or p_month is null or p_month not between 1 and 12 or p_year not between 2020 and 2100 then false
           else make_date(p_year, p_month, 1) in (t.this_month, (t.this_month + interval '1 month')::date)
         end
    from t;
$$;

create or replace function public.conduct_monthly_lottery(p_year integer, p_month integer, p_request_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_admin    uuid := auth.uid();
  v_today    date := public.today_ist();
  v_policy   jsonb := public.lottery_policy();
  v_target   integer := (v_policy ->> 'monthly_target')::integer;
  v_existing public.lottery_draws;
  v_draw_id  uuid;
  v_e        record;
  v_alloc    jsonb;
  v_hash     text;
  v_registered integer;
begin
  if v_admin is null or not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
  if p_request_id is null then
    raise exception 'A request id is required.' using errcode = '22023';
  end if;
  if p_year is null or p_month is null or not public.lottery_month_allowed(p_year, p_month) then
    raise exception 'A lottery can only be conducted for the current or the next month.' using errcode = 'PL002';
  end if;

  -- Serialise every lottery run. A second caller waits here, then sees the
  -- first caller's committed lottery below.
  perform pg_advisory_xact_lock(hashtextextended('prajoshanti.conduct_monthly_lottery', 0));

  select d.* into v_existing
    from public.lottery_draws d
   where d.draw_year = p_year and d.draw_month = p_month and d.draw_status <> 'cancelled';
  if found then
    if v_existing.request_id = p_request_id then
      -- Same request retried (double click, network retry): return it, never rerun.
      return jsonb_build_object('draw_id', v_existing.id, 'replayed', true,
                                'total_selected', v_existing.total_selected);
    end if;
    raise exception 'A lottery has already been conducted for this month. Results cannot be replaced.'
      using errcode = 'PL001', detail = v_existing.id::text;
  end if;
  if exists (select 1 from public.lottery_draws d where d.request_id = p_request_id) then
    raise exception 'This request id was already used for another month.' using errcode = '22023';
  end if;

  select count(*) into v_registered from public.beneficiaries where registration_status <> 'archived';

  insert into public.lottery_draws (
    draw_month, draw_year, target_count, draw_status, conducted_by, conducted_by_email,
    lottery_date, request_id, policy_version, policy, total_registered
  ) values (
    p_month, p_year, v_target, 'draft', v_admin,
    (select u.email from auth.users u where u.id = v_admin),
    v_today, p_request_id, v_policy ->> 'version', v_policy, v_registered
  )
  returning id into v_draw_id;

  -- Rank everyone eligible: priority first, then a 128-bit key from the
  -- operating system's CSPRNG (pgcrypto), i.e. a uniformly random order within
  -- each priority. The first v_target places are selected.
  insert into public.lottery_draw_eligibility
    (lottery_draw_id, beneficiary_id, priority_category, age_at_draw, selected, selection_order)
  select v_draw_id, r.beneficiary_id, r.priority_category, r.age_years,
         r.rn <= v_target, case when r.rn <= v_target then r.rn end
    from (
      select p.*, row_number() over (order by p.priority_category, p.random_key, p.beneficiary_id) as rn
        from (
          select pool.beneficiary_id, pool.priority_category, pool.age_years,
                 extensions.gen_random_bytes(16) as random_key
            from public.lottery_eligible_pool(v_today) pool
        ) p
    ) r;

  insert into public.lottery_selections (
    lottery_draw_id, beneficiary_id, priority_category, selection_order,
    beneficiary_code, full_name_snapshot, age_at_draw, selected_at
  )
  select v_draw_id, e.beneficiary_id, e.priority_category, e.selection_order,
         b.beneficiary_code, b.full_name, e.age_at_draw, now()
    from public.lottery_draw_eligibility e
    join public.beneficiaries b on b.id = e.beneficiary_id
   where e.lottery_draw_id = v_draw_id and e.selected;

  select count(*)                                              as eligible,
         count(*) filter (where priority_category = 1)         as e1,
         count(*) filter (where priority_category = 2)         as e2,
         count(*) filter (where priority_category = 3)         as e3,
         count(*) filter (where selected)                      as selected,
         count(*) filter (where selected and priority_category = 1) as s1,
         count(*) filter (where selected and priority_category = 2) as s2,
         count(*) filter (where selected and priority_category = 3) as s3
    into v_e
    from public.lottery_draw_eligibility
   where lottery_draw_id = v_draw_id;

  -- Nobody eligible: refuse (rolls everything back) rather than permanently
  -- recording an empty lottery that would block this month.
  if v_e.eligible = 0 then
    raise exception 'No beneficiaries are eligible. Nothing was recorded; the lottery can be conducted once women are eligible.'
      using errcode = 'PL003';
  end if;

  -- Defensive check: the result must match the published allocation rule.
  v_alloc := public.lottery_allocation(v_e.e1::integer, v_e.e2::integer, v_e.e3::integer, v_target);
  if (v_alloc ->> '1')::integer <> v_e.s1 or (v_alloc ->> '2')::integer <> v_e.s2
     or (v_alloc ->> '3')::integer <> v_e.s3 then
    raise exception 'Lottery allocation check failed; nothing was saved.' using errcode = 'P0001';
  end if;

  select encode(extensions.digest(
           coalesce(string_agg(s.selection_order || ':' || s.beneficiary_id || ':' || s.priority_category, ',' order by s.selection_order), ''),
           'sha256'), 'hex')
    into v_hash
    from public.lottery_selections s
   where s.lottery_draw_id = v_draw_id;

  update public.lottery_draws
     set draw_status = 'completed',
         conducted_at = now(),
         total_selected = v_e.selected,
         eligible_total = v_e.eligible,
         eligible_priority_1 = v_e.e1, eligible_priority_2 = v_e.e2, eligible_priority_3 = v_e.e3,
         selected_priority_1 = v_e.s1, selected_priority_2 = v_e.s2, selected_priority_3 = v_e.s3,
         results_sha256 = v_hash
   where id = v_draw_id;

  insert into public.audit_logs (admin_id, action, entity_type, entity_id, details)
  values (v_admin, 'conduct_lottery', 'lottery_draws', v_draw_id, jsonb_build_object(
    'year', p_year, 'month', p_month, 'lottery_date', v_today,
    'policy_version', v_policy ->> 'version', 'target', v_target,
    'eligible', jsonb_build_object('1', v_e.e1, '2', v_e.e2, '3', v_e.e3, 'total', v_e.eligible),
    'selected', jsonb_build_object('1', v_e.s1, '2', v_e.s2, '3', v_e.s3, 'total', v_e.selected),
    'shortfall', v_target - v_e.selected,
    'results_sha256', v_hash
  ));

  return jsonb_build_object(
    'draw_id', v_draw_id, 'replayed', false,
    'lottery_date', v_today, 'target', v_target,
    'eligible_total', v_e.eligible, 'total_selected', v_e.selected,
    'selected', jsonb_build_object('1', v_e.s1, '2', v_e.s2, '3', v_e.s3),
    'shortfall', v_target - v_e.selected
  );
exception
  when unique_violation then
    -- Backstop for the one-lottery-per-month index.
    raise exception 'A lottery has already been conducted for this month. Results cannot be replaced.'
      using errcode = 'PL001';
end;
$$;

revoke all on function public.conduct_monthly_lottery(integer, integer, uuid) from public, anon;
grant execute on function public.conduct_monthly_lottery(integer, integer, uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Read side: preview, per-draw summary, dashboard
-- -----------------------------------------------------------------------------
-- Draws with live collection counts. security_invoker: RLS applies.
create or replace view public.lottery_draw_summary
with (security_invoker = true)
as
select
  d.id, d.draw_year, d.draw_month, d.draw_status, d.lottery_date, d.conducted_at,
  d.conducted_by_email, d.target_count, d.total_selected, d.total_registered,
  d.eligible_total, d.eligible_priority_1, d.eligible_priority_2, d.eligible_priority_3,
  d.selected_priority_1, d.selected_priority_2, d.selected_priority_3,
  d.policy_version, d.results_sha256,
  greatest(d.target_count - d.total_selected, 0) as shortfall,
  coalesce(c.pending, 0)   as pending_collections,
  coalesce(c.collected, 0) as completed_collections
from public.lottery_draws d
left join lateral (
  select count(*) filter (where s.collection_status = 'pending')   as pending,
         count(*) filter (where s.collection_status = 'collected') as collected
    from public.lottery_selections s
   where s.lottery_draw_id = d.id
) c on true
where d.draw_status <> 'draft';

revoke all on public.lottery_draw_summary from anon, authenticated;
grant select on public.lottery_draw_summary to authenticated;

create or replace function public.get_lottery_overview(p_year integer, p_month integer)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_today  date := public.today_ist();
  v_policy jsonb := public.lottery_policy();
  v_target integer := (v_policy ->> 'monthly_target')::integer;
  v_e      record;
  v_draw   jsonb;
  v_allowed boolean;
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  select count(*) as total,
         count(*) filter (where priority_category = 1) as e1,
         count(*) filter (where priority_category = 2) as e2,
         count(*) filter (where priority_category = 3) as e3
    into v_e
    from public.lottery_eligible_pool(v_today);

  select to_jsonb(s) into v_draw
    from public.lottery_draw_summary s
   where s.draw_year = p_year and s.draw_month = p_month and s.draw_status <> 'cancelled';

  v_allowed := coalesce(public.lottery_month_allowed(p_year, p_month), false);

  return jsonb_build_object(
    'year', p_year, 'month', p_month,
    'preview_date', v_today,
    'policy', v_policy,
    'target', v_target,
    'total_registered', (select count(*) from public.beneficiaries where registration_status <> 'archived'),
    'eligible', jsonb_build_object('1', v_e.e1, '2', v_e.e2, '3', v_e.e3, 'total', v_e.total),
    'expected', public.lottery_allocation(v_e.e1::integer, v_e.e2::integer, v_e.e3::integer, v_target),
    'draw', v_draw,
    'month_allowed', v_allowed,
    'can_conduct', v_allowed and v_draw is null
  );
end;
$$;

revoke all on function public.get_lottery_overview(integer, integer) from public, anon;
grant execute on function public.get_lottery_overview(integer, integer) to authenticated;

-- Dashboard: same as migration 004 plus the current month's lottery.
create or replace function public.get_dashboard_summary(p_months integer default 6)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_today        date := public.today_ist();
  v_month        smallint := extract(month from v_today)::smallint;
  v_year         smallint := extract(year from v_today)::smallint;
  v_months       integer := least(greatest(coalesce(p_months, 6), 1), 24);
  v_month_start  date := date_trunc('month', v_today::timestamp)::date;
  v_start        date := (v_month_start - make_interval(months => v_months - 1))::date;
  v_result       jsonb;
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  with months as (
    select generate_series(v_start::timestamp, v_month_start::timestamp, interval '1 month')::date as month_start
  ),
  registrations as (
    select date_trunc('month', registration_date::timestamp)::date as month_start, count(*) as total
      from public.beneficiaries
     where registration_date >= v_start
     group by 1
  ),
  distributions as (
    select date_trunc('month', distribution_date::timestamp)::date as month_start, count(*) as total
      from public.ration_distributions
     where distribution_status = 'completed'
       and distribution_date >= v_start
     group by 1
  ),
  current_draw as (
    select * from public.lottery_draw_summary
     where draw_month = v_month and draw_year = v_year and draw_status <> 'cancelled'
  ),
  current_draw_selections as (
    select s.collection_status
      from public.lottery_selections s
      join current_draw d on d.id = s.lottery_draw_id
  )
  select jsonb_build_object(
    'generated_for', v_today,
    'stats', jsonb_build_object(
      'total_registered',
        (select count(*) from public.beneficiaries where registration_status <> 'archived'),
      'eligible',
        (select count(*) from public.beneficiary_eligibility where is_eligible),
      'selected_this_month',
        (select count(*) from current_draw_selections where collection_status <> 'cancelled'),
      'pending_collection',
        (select count(*) from current_draw_selections where collection_status = 'pending'),
      'collected_this_month',
        (select count(*) from current_draw_selections where collection_status = 'collected'),
      'completed_distributions',
        (select count(*) from public.ration_distributions where distribution_status = 'completed')
    ),
    'current_lottery', jsonb_build_object(
      'year', v_year, 'month', v_month,
      'target', (public.lottery_policy() ->> 'monthly_target')::integer,
      'draw', (select to_jsonb(d) from current_draw d limit 1)
    ),
    'monthly_registrations',
      (select coalesce(jsonb_agg(jsonb_build_object('month', m.month_start, 'total', coalesce(r.total, 0)) order by m.month_start), '[]'::jsonb)
         from months m left join registrations r using (month_start)),
    'monthly_distributions',
      (select coalesce(jsonb_agg(jsonb_build_object('month', m.month_start, 'total', coalesce(d.total, 0)) order by m.month_start), '[]'::jsonb)
         from months m left join distributions d using (month_start))
  )
  into v_result;

  return v_result;
end;
$$;

revoke all on function public.get_dashboard_summary(integer) from public, anon;
grant execute on function public.get_dashboard_summary(integer) to authenticated;

-- Internal helpers are not callable from the API.
revoke all on function public.lottery_policy() from public, anon;
grant execute on function public.lottery_policy() to authenticated;
revoke all on function public.lottery_allocation(integer, integer, integer, integer) from public, anon;
grant execute on function public.lottery_allocation(integer, integer, integer, integer) to authenticated;
revoke all on function public.lottery_month_allowed(integer, integer) from public, anon;
grant execute on function public.lottery_month_allowed(integer, integer) to authenticated;
revoke all on function public.lottery_draws_guard() from public, anon, authenticated;
revoke all on function public.lottery_children_guard() from public, anon, authenticated;

notify pgrst, 'reload schema';
