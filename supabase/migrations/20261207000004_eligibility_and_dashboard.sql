-- =============================================================================
-- Migration 004: Eligibility helpers and dashboard statistics
-- =============================================================================
-- The lottery engine itself is a later phase. These helpers encode the priority
-- hierarchy once, in the database, so the dashboard and the future lottery use
-- exactly the same definitions:
--   Priority 1: woman with a disability
--   Priority 2: woman above 50 years of age (more than 50 completed years)
--   Priority 3: woman without a husband (any husband_status other than 'married')
-- A woman meeting several conditions belongs ONLY to her highest priority.
-- A beneficiary is "eligible" when registration_status = 'active' and she falls
-- into one of the three categories.
-- =============================================================================

create or replace function public.age_in_years(p_date_of_birth date, p_reference_date date)
returns integer
language sql
immutable
set search_path = ''
as $$
  select extract(year from age(p_reference_date, p_date_of_birth))::integer;
$$;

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
    when public.age_in_years(p_date_of_birth, p_reference_date) > 50 then 2
    when p_husband_status <> 'married' then 3
    else null
  end::smallint;
$$;

-- Today's date in India (the programme's operating timezone).
create or replace function public.today_ist()
returns date
language sql
stable
set search_path = ''
as $$
  select (now() at time zone 'Asia/Kolkata')::date;
$$;

-- -----------------------------------------------------------------------------
-- View: per-beneficiary eligibility (respects RLS of the querying user).
-- -----------------------------------------------------------------------------
create or replace view public.beneficiary_eligibility
with (security_invoker = true)
as
select
  b.id,
  b.beneficiary_code,
  b.full_name,
  b.registration_status,
  public.age_in_years(b.date_of_birth, public.today_ist()) as age_years,
  public.beneficiary_priority_category(
    b.has_disability, b.date_of_birth, b.husband_status, public.today_ist()
  ) as priority_category,
  (
    b.registration_status = 'active'
    and public.beneficiary_priority_category(
          b.has_disability, b.date_of_birth, b.husband_status, public.today_ist()
        ) is not null
  ) as is_eligible
from public.beneficiaries b;

revoke all on public.beneficiary_eligibility from anon, authenticated;
grant select on public.beneficiary_eligibility to authenticated;

-- -----------------------------------------------------------------------------
-- get_dashboard_summary(): all dashboard figures in one round trip.
-- SECURITY INVOKER, so RLS still applies; it also refuses non-admins outright.
-- -----------------------------------------------------------------------------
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
  current_draw_selections as (
    select s.collection_status
      from public.lottery_selections s
      join public.lottery_draws d on d.id = s.lottery_draw_id
     where d.draw_month = v_month
       and d.draw_year  = v_year
       and d.draw_status <> 'cancelled'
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
      'completed_distributions',
        (select count(*) from public.ration_distributions where distribution_status = 'completed')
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
