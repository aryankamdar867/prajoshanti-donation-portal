-- =============================================================================
-- Prajoshanti Beneficiary & Ration Distribution Portal
-- Migration 001: Core schema (types, tables, constraints, indexes, triggers)
-- =============================================================================
-- Design principles
--   * Raw Aadhaar numbers and biometric data are NEVER stored. Only a masked
--     number (XXXX XXXX 1234) and a path to an image in a PRIVATE bucket.
--   * Historical records (lottery draws, selections, distributions, audit logs)
--     are append-only in practice: deletes are blocked by triggers and RLS.
--   * Beneficiaries are archived via registration_status, never deleted.
-- =============================================================================

-- gen_random_uuid() is built into PostgreSQL 13+; no extension required.

-- -----------------------------------------------------------------------------
-- Enumerated types
-- -----------------------------------------------------------------------------
create type public.gender_type as enum ('female', 'male', 'other');

create type public.husband_status_type as enum (
  'married',
  'widowed',
  'divorced',
  'separated',
  'deserted',
  'never_married'
);

create type public.registration_status_type as enum (
  'pending_verification',
  'active',
  'inactive',
  'rejected',
  'archived'
);

create type public.draw_status_type as enum (
  'draft',
  'completed',
  'finalised',
  'cancelled'
);

create type public.collection_status_type as enum (
  'pending',
  'collected',
  'not_collected',
  'cancelled'
);

create type public.distribution_status_type as enum (
  'pending',
  'completed',
  'cancelled'
);

create type public.verification_method_type as enum (
  'manual',
  'aadhaar_otp',
  'aadhaar_biometric'
);

-- -----------------------------------------------------------------------------
-- Shared trigger: maintain updated_at
-- -----------------------------------------------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Shared trigger: block deletes on historical tables
-- -----------------------------------------------------------------------------
create or replace function public.prevent_delete()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'Deleting rows from % is not permitted. Historical records must be retained; change the status instead.', tg_table_name
    using errcode = 'P0001';
end;
$$;

-- =============================================================================
-- beneficiaries
-- =============================================================================
create sequence public.beneficiary_code_seq start with 1 increment by 1;

create table public.beneficiaries (
  id                       uuid primary key default gen_random_uuid(),
  beneficiary_code         text not null unique
                             default ('PRJ-' || lpad(nextval('public.beneficiary_code_seq')::text, 6, '0')),
  full_name                text not null,
  date_of_birth            date not null,
  gender                   public.gender_type not null default 'female',
  address                  text not null,
  masked_aadhaar_number    text,
  aadhaar_image_path       text,
  mobile_number            text,
  has_disability           boolean not null default false,
  disability_details       text,
  household_members_count  integer not null default 1,
  husband_status           public.husband_status_type not null,
  registration_date        date not null default ((now() at time zone 'Asia/Kolkata')::date),
  registration_status      public.registration_status_type not null default 'pending_verification',
  created_by               uuid references auth.users (id) on delete set null default auth.uid(),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),

  constraint beneficiaries_full_name_length
    check (char_length(btrim(full_name)) between 2 and 150),
  constraint beneficiaries_dob_valid
    check (date_of_birth > date '1900-01-01' and date_of_birth <= registration_date),
  constraint beneficiaries_address_length
    check (char_length(btrim(address)) between 5 and 500),
  -- Only the masked form may ever be stored, e.g. "XXXX XXXX 1234".
  constraint beneficiaries_masked_aadhaar_format
    check (masked_aadhaar_number is null or masked_aadhaar_number ~ '^XXXX XXXX [0-9]{4}$'),
  -- Indian mobile number: 10 digits starting 6-9 (no country code).
  constraint beneficiaries_mobile_format
    check (mobile_number is null or mobile_number ~ '^[6-9][0-9]{9}$'),
  constraint beneficiaries_household_count_range
    check (household_members_count between 1 and 50),
  constraint beneficiaries_disability_details_consistency
    check (has_disability or disability_details is null),
  constraint beneficiaries_aadhaar_path_format
    check (aadhaar_image_path is null or aadhaar_image_path !~ '^(https?:)?//')
);

comment on table  public.beneficiaries is 'Registered women beneficiaries. Never hard-deleted; archive via registration_status.';
comment on column public.beneficiaries.masked_aadhaar_number is 'Masked Aadhaar only (XXXX XXXX 1234). The full number must never be stored.';
comment on column public.beneficiaries.aadhaar_image_path is 'Object path inside the private aadhaar-images storage bucket (not a public URL).';

create index beneficiaries_registration_date_idx on public.beneficiaries (registration_date desc);
create index beneficiaries_created_at_idx        on public.beneficiaries (created_at desc);
create index beneficiaries_status_idx            on public.beneficiaries (registration_status);
create index beneficiaries_mobile_idx            on public.beneficiaries (mobile_number) where mobile_number is not null;
create index beneficiaries_full_name_idx         on public.beneficiaries (lower(full_name));
create index beneficiaries_eligibility_idx       on public.beneficiaries (registration_status, has_disability, date_of_birth, husband_status);

create trigger beneficiaries_set_updated_at
  before update on public.beneficiaries
  for each row execute function public.set_updated_at();

-- beneficiary_code is immutable once assigned.
create or replace function public.protect_beneficiary_code()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.beneficiary_code is distinct from old.beneficiary_code then
    raise exception 'beneficiary_code cannot be changed once assigned';
  end if;
  if new.created_at is distinct from old.created_at then
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

create trigger beneficiaries_protect_code
  before update on public.beneficiaries
  for each row execute function public.protect_beneficiary_code();

-- Beneficiaries are archived, never deleted (they may be referenced by history).
create trigger beneficiaries_prevent_delete
  before delete on public.beneficiaries
  for each row execute function public.prevent_delete();

-- =============================================================================
-- lottery_draws
-- =============================================================================
create table public.lottery_draws (
  id              uuid primary key default gen_random_uuid(),
  draw_month      smallint not null,
  draw_year       smallint not null,
  target_count    integer not null default 200,
  total_selected  integer not null default 0,
  draw_status     public.draw_status_type not null default 'draft',
  random_seed     text,
  notes           text,
  conducted_by    uuid references auth.users (id) on delete set null default auth.uid(),
  conducted_at    timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),

  constraint lottery_draws_month_range  check (draw_month between 1 and 12),
  constraint lottery_draws_year_range   check (draw_year between 2020 and 2100),
  constraint lottery_draws_target_range check (target_count > 0 and target_count <= 1000),
  constraint lottery_draws_selected_range check (total_selected >= 0 and total_selected <= target_count)
);

comment on table public.lottery_draws is 'One row per monthly lottery. Cancelled draws are retained for history.';

-- Only one non-cancelled draw may exist for a given month.
create unique index lottery_draws_one_active_per_month_idx
  on public.lottery_draws (draw_year, draw_month)
  where draw_status <> 'cancelled';

create index lottery_draws_period_idx on public.lottery_draws (draw_year desc, draw_month desc);

create trigger lottery_draws_set_updated_at
  before update on public.lottery_draws
  for each row execute function public.set_updated_at();

create trigger lottery_draws_prevent_delete
  before delete on public.lottery_draws
  for each row execute function public.prevent_delete();

-- =============================================================================
-- lottery_selections
-- =============================================================================
create table public.lottery_selections (
  id                 uuid primary key default gen_random_uuid(),
  lottery_draw_id    uuid not null references public.lottery_draws (id) on delete restrict,
  beneficiary_id     uuid not null references public.beneficiaries (id) on delete restrict,
  priority_category  smallint not null,
  selection_order    integer not null,
  collection_status  public.collection_status_type not null default 'pending',
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),

  constraint lottery_selections_priority_range check (priority_category between 1 and 3),
  constraint lottery_selections_order_positive check (selection_order > 0),
  -- A beneficiary must not be selected twice in the same draw.
  constraint lottery_selections_unique_beneficiary_per_draw unique (lottery_draw_id, beneficiary_id),
  constraint lottery_selections_unique_order_per_draw       unique (lottery_draw_id, selection_order),
  -- Supports the composite FK from ration_distributions (keeps beneficiary consistent).
  constraint lottery_selections_id_beneficiary_key          unique (id, beneficiary_id)
);

comment on column public.lottery_selections.priority_category is '1 = disability, 2 = above 50 years, 3 = without husband. Highest applicable category only.';

create index lottery_selections_beneficiary_idx on public.lottery_selections (beneficiary_id);
create index lottery_selections_status_idx      on public.lottery_selections (lottery_draw_id, collection_status);

create trigger lottery_selections_set_updated_at
  before update on public.lottery_selections
  for each row execute function public.set_updated_at();

create trigger lottery_selections_prevent_delete
  before delete on public.lottery_selections
  for each row execute function public.prevent_delete();

-- =============================================================================
-- ration_distributions
-- =============================================================================
create table public.ration_distributions (
  id                    uuid primary key default gen_random_uuid(),
  beneficiary_id        uuid not null references public.beneficiaries (id) on delete restrict,
  lottery_selection_id  uuid,
  distribution_date     date not null default ((now() at time zone 'Asia/Kolkata')::date),
  ration_quantity       numeric(10, 2) not null,
  quantity_unit         text not null default 'kg',
  distribution_status   public.distribution_status_type not null default 'pending',
  verification_method   public.verification_method_type,
  verified_by           uuid references auth.users (id) on delete set null,
  verified_at           timestamptz,
  notes                 text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),

  constraint ration_distributions_quantity_positive check (ration_quantity > 0),
  constraint ration_distributions_unit_valid
    check (quantity_unit in ('kg', 'g', 'litre', 'ml', 'packet', 'kit', 'unit')),
  -- A completed distribution must record who verified it.
  constraint ration_distributions_completed_verified
    check (distribution_status <> 'completed' or verified_by is not null),
  -- The selection (if any) must belong to the same beneficiary.
  constraint ration_distributions_selection_fk
    foreign key (lottery_selection_id, beneficiary_id)
    references public.lottery_selections (id, beneficiary_id)
    on delete restrict
);

-- At most one completed distribution per lottery selection.
create unique index ration_distributions_one_completed_per_selection_idx
  on public.ration_distributions (lottery_selection_id)
  where distribution_status = 'completed' and lottery_selection_id is not null;

create index ration_distributions_beneficiary_idx on public.ration_distributions (beneficiary_id);
create index ration_distributions_date_idx        on public.ration_distributions (distribution_date desc);
create index ration_distributions_status_idx      on public.ration_distributions (distribution_status);

create trigger ration_distributions_set_updated_at
  before update on public.ration_distributions
  for each row execute function public.set_updated_at();

create trigger ration_distributions_prevent_delete
  before delete on public.ration_distributions
  for each row execute function public.prevent_delete();

-- =============================================================================
-- audit_logs (append-only)
-- =============================================================================
create table public.audit_logs (
  id           uuid primary key default gen_random_uuid(),
  admin_id     uuid references auth.users (id) on delete set null default auth.uid(),
  action       text not null,
  entity_type  text not null,
  entity_id    uuid,
  details      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),

  constraint audit_logs_action_length      check (char_length(action) between 1 and 100),
  constraint audit_logs_entity_type_length check (char_length(entity_type) between 1 and 100),
  constraint audit_logs_details_object     check (jsonb_typeof(details) = 'object')
);

create index audit_logs_created_at_idx on public.audit_logs (created_at desc);
create index audit_logs_entity_idx     on public.audit_logs (entity_type, entity_id);
create index audit_logs_admin_idx      on public.audit_logs (admin_id);

create or replace function public.prevent_audit_modification()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception 'audit_logs is append-only' using errcode = 'P0001';
end;
$$;

create trigger audit_logs_prevent_update
  before update on public.audit_logs
  for each row execute function public.prevent_audit_modification();

create trigger audit_logs_prevent_delete
  before delete on public.audit_logs
  for each row execute function public.prevent_audit_modification();

-- -----------------------------------------------------------------------------
-- Automatic audit trail for data tables.
-- Records WHICH columns changed, never their values, so no personal data
-- (names, Aadhaar masks, mobile numbers) is copied into the audit log.
-- -----------------------------------------------------------------------------
create or replace function public.log_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  changed_columns text[];
  row_id uuid;
begin
  if tg_op = 'INSERT' then
    row_id := new.id;
    changed_columns := null;
  else
    row_id := new.id;
    select array_agg(n.key order by n.key)
      into changed_columns
      from jsonb_each(to_jsonb(new)) n
      join jsonb_each(to_jsonb(old)) o using (key)
     where n.value is distinct from o.value
       and n.key not in ('updated_at');
    if changed_columns is null then
      return new; -- nothing meaningful changed
    end if;
  end if;

  insert into public.audit_logs (admin_id, action, entity_type, entity_id, details)
  values (
    auth.uid(),
    lower(tg_op),
    tg_table_name,
    row_id,
    case
      when changed_columns is null then '{}'::jsonb
      else jsonb_build_object('changed_columns', to_jsonb(changed_columns))
    end
  );
  return new;
end;
$$;

revoke all on function public.log_row_change() from public;

create trigger beneficiaries_audit
  after insert or update on public.beneficiaries
  for each row execute function public.log_row_change();

create trigger lottery_draws_audit
  after insert or update on public.lottery_draws
  for each row execute function public.log_row_change();

create trigger lottery_selections_audit
  after insert or update on public.lottery_selections
  for each row execute function public.log_row_change();

create trigger ration_distributions_audit
  after insert or update on public.ration_distributions
  for each row execute function public.log_row_change();
