-- =============================================================================
-- Migration 005: Beneficiary registration (Phase 2)
-- =============================================================================
-- Adds what the registration workflow needs, without weakening anything from
-- migrations 001-004:
--   * husband_status gains 'other'; new husband_name, remarks, consent and
--     duplicate-detection columns.
--   * Human-readable beneficiary IDs (PRA-2026-00001) generated ONLY in the
--     database by a per-year counter that is safe under concurrent inserts.
--   * Registration goes through register_beneficiary(): server-side validation,
--     mandatory consent, idempotent retries (no double registration) and an
--     optional keyed-HMAC Aadhaar duplicate check.
--   * Privileges are TIGHTENED: authenticated users can no longer INSERT into
--     beneficiaries directly, and may UPDATE only the editable columns.
--   * The admin may delete an Aadhaar image ONLY when no beneficiary references
--     it (cleans up uploads from abandoned/failed registrations).
--
-- The full Aadhaar number is never stored. When the duplicate check is enabled
-- (see supabase/setup/enable_aadhaar_duplicate_check.sql) only an HMAC-SHA256
-- of it, keyed with a secret held in Supabase Vault, is stored. The key never
-- leaves the database and is never sent to the browser.
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

-- -----------------------------------------------------------------------------
-- 1. Husband status: add 'other'. ('never_married' is labelled "Unmarried" in
--    the UI.) The new value is deliberately not referenced elsewhere in this
--    migration, so it is safe inside a single transaction.
-- -----------------------------------------------------------------------------
alter type public.husband_status_type add value if not exists 'other';

-- -----------------------------------------------------------------------------
-- 2. New columns
-- -----------------------------------------------------------------------------
alter table public.beneficiaries
  add column if not exists husband_name        text,
  add column if not exists remarks             text,
  add column if not exists consent_recorded_at timestamptz,
  add column if not exists consent_version     text,
  add column if not exists aadhaar_dedup_hash  text,
  add column if not exists submission_id       uuid,
  add column if not exists ocr_assisted        boolean not null default false;

comment on column public.beneficiaries.husband_name        is 'Optional. Not allowed when husband_status = never_married.';
comment on column public.beneficiaries.consent_recorded_at is 'When the admin confirmed the beneficiary consented to Aadhaar document processing.';
comment on column public.beneficiaries.consent_version     is 'Version of the consent wording shown to the admin at registration.';
comment on column public.beneficiaries.aadhaar_dedup_hash  is 'HMAC-SHA256 of the Aadhaar number keyed with a Vault secret (duplicate detection only). NULL when the check is not enabled. Never a plain hash.';
comment on column public.beneficiaries.submission_id       is 'Idempotency key generated per registration form; a retried submission returns the original row instead of creating a duplicate.';
comment on column public.beneficiaries.ocr_assisted        is 'True if OCR pre-filled any field (all values are still admin-confirmed).';

alter table public.beneficiaries
  add constraint beneficiaries_husband_name_length
    check (husband_name is null or char_length(btrim(husband_name)) between 2 and 150),
  add constraint beneficiaries_husband_name_applicable
    check (husband_name is null or husband_status <> 'never_married'),
  add constraint beneficiaries_remarks_length
    check (remarks is null or char_length(remarks) <= 1000),
  add constraint beneficiaries_disability_details_length
    check (disability_details is null or char_length(disability_details) <= 500),
  add constraint beneficiaries_consent_version_length
    check (consent_version is null or char_length(consent_version) between 1 and 50),
  add constraint beneficiaries_dedup_hash_format
    check (aadhaar_dedup_hash is null or aadhaar_dedup_hash ~ '^[0-9a-f]{64}$');

-- A stored Aadhaar document always requires recorded consent, and free-text
-- fields must not contain anything shaped like a 12-digit Aadhaar number.
-- NOT VALID so any pre-existing test rows are not rejected; both are enforced
-- for every new insert and update.
alter table public.beneficiaries
  add constraint beneficiaries_document_requires_consent
    check (aadhaar_image_path is null or consent_recorded_at is not null) not valid,
  add constraint beneficiaries_no_aadhaar_in_free_text
    check (
      concat_ws(' ', address, remarks, disability_details, husband_name)
        !~ '(^|[^0-9])[0-9]{4}[ -]?[0-9]{4}[ -]?[0-9]{4}([^0-9]|$)'
    ) not valid;

create unique index if not exists beneficiaries_aadhaar_dedup_hash_key
  on public.beneficiaries (aadhaar_dedup_hash) where aadhaar_dedup_hash is not null;
create unique index if not exists beneficiaries_submission_id_key
  on public.beneficiaries (submission_id) where submission_id is not null;
-- One document per beneficiary; also makes the storage delete-policy lookup fast.
create unique index if not exists beneficiaries_aadhaar_image_path_key
  on public.beneficiaries (aadhaar_image_path) where aadhaar_image_path is not null;
create index if not exists beneficiaries_dob_idx
  on public.beneficiaries (date_of_birth);

-- -----------------------------------------------------------------------------
-- 3. Beneficiary ID generation: PRA-<year>-<5+ digit sequence>, per year.
--    The counter row is locked by INSERT ... ON CONFLICT DO UPDATE, so
--    concurrent registrations serialise on it and can never receive the same
--    number. Rolled-back inserts roll the counter back too (no gaps).
-- -----------------------------------------------------------------------------
create table if not exists public.beneficiary_code_counters (
  code_year   smallint primary key,
  last_value  integer not null,
  updated_at  timestamptz not null default now(),
  constraint beneficiary_code_counters_year_range check (code_year between 2020 and 2100),
  constraint beneficiary_code_counters_value_positive check (last_value > 0)
);

comment on table public.beneficiary_code_counters is 'Internal: last issued beneficiary sequence per year. Not accessible to API roles.';

alter table public.beneficiary_code_counters enable row level security;
revoke all on public.beneficiary_code_counters from anon, authenticated;
-- No policies: API roles cannot read or modify it. Only the trigger below can.

create or replace function public.assign_beneficiary_code()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year smallint;
  v_next integer;
begin
  v_year := extract(year from coalesce(new.registration_date, public.today_ist()))::smallint;

  insert into public.beneficiary_code_counters as c (code_year, last_value)
  values (v_year, 1)
  on conflict (code_year)
  do update set last_value = c.last_value + 1, updated_at = now()
  returning c.last_value into v_next;

  -- Always overwrite: the client can never choose the beneficiary ID.
  new.beneficiary_code := format(
    'PRA-%s-%s', v_year, lpad(v_next::text, greatest(5, char_length(v_next::text)), '0')
  );
  return new;
end;
$$;

revoke all on function public.assign_beneficiary_code() from public, anon, authenticated;

alter table public.beneficiaries alter column beneficiary_code drop default;

drop trigger if exists beneficiaries_assign_code on public.beneficiaries;
create trigger beneficiaries_assign_code
  before insert on public.beneficiaries
  for each row execute function public.assign_beneficiary_code();

-- -----------------------------------------------------------------------------
-- 4. Private helpers (schema not exposed through the Data API)
-- -----------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

-- Verhoeff checksum used by Aadhaar numbers (catches OCR / typing mistakes).
create or replace function private.aadhaar_checksum_valid(p_digits text)
returns boolean
language plpgsql
immutable
set search_path = ''
as $$
declare
  d constant smallint[] := array[
    [0,1,2,3,4,5,6,7,8,9],[1,2,3,4,0,6,7,8,9,5],[2,3,4,0,1,7,8,9,5,6],
    [3,4,0,1,2,8,9,5,6,7],[4,0,1,2,3,9,5,6,7,8],[5,9,8,7,6,0,4,3,2,1],
    [6,5,9,8,7,1,0,4,3,2],[7,6,5,9,8,2,1,0,4,3],[8,7,6,5,9,3,2,1,0,4],
    [9,8,7,6,5,4,3,2,1,0]];
  p constant smallint[] := array[
    [0,1,2,3,4,5,6,7,8,9],[1,5,7,6,2,8,3,0,9,4],[5,8,0,3,7,9,6,1,4,2],
    [8,9,1,6,0,4,3,5,2,7],[9,4,5,3,1,2,6,8,7,0],[4,2,8,6,5,7,3,9,0,1],
    [2,7,9,3,8,0,6,4,1,5],[7,0,4,6,9,1,3,2,5,8]];
  c smallint := 0;
  n integer;
  i integer;
begin
  if p_digits is null or p_digits !~ '^[0-9]+$' then
    return false;
  end if;
  n := char_length(p_digits);
  for i in 0 .. n - 1 loop
    c := d[c + 1][p[(i % 8) + 1][substr(p_digits, n - i, 1)::smallint + 1] + 1];
  end loop;
  return c = 0;
end;
$$;

revoke all on function private.aadhaar_checksum_valid(text) from public, anon, authenticated;

-- Keyed HMAC for duplicate detection. Returns NULL (check disabled) unless the
-- Vault secret 'aadhaar_dedup_key' exists. Never raises with the input value.
create or replace function private.aadhaar_dedup_hash(p_digits text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  begin
    select ds.decrypted_secret
      into v_key
      from vault.decrypted_secrets ds
     where ds.name = 'aadhaar_dedup_key'
     limit 1;
  exception
    when undefined_table or invalid_schema_name or insufficient_privilege then
      return null;
  end;

  if v_key is null or char_length(v_key) < 32 then
    return null;
  end if;

  return encode(
    extensions.hmac(
      convert_to('prajoshanti:aadhaar:v1:' || p_digits, 'UTF8'),
      convert_to(v_key, 'UTF8'),
      'sha256'
    ),
    'hex'
  );
end;
$$;

revoke all on function private.aadhaar_dedup_hash(text) from public, anon, authenticated;

-- Normalises and validates an Aadhaar number; returns the 12 digits or raises
-- a generic error that never echoes the value.
create or replace function private.normalise_aadhaar(p_aadhaar_number text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_digits text := regexp_replace(coalesce(p_aadhaar_number, ''), '[\s-]', '', 'g');
begin
  if v_digits !~ '^[2-9][0-9]{11}$' or not private.aadhaar_checksum_valid(v_digits) then
    raise exception 'The Aadhaar number is not valid. Check all 12 digits.'
      using errcode = '22023';
  end if;
  return v_digits;
end;
$$;

revoke all on function private.normalise_aadhaar(text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 5. check_aadhaar_duplicate(): lets the review step warn before submitting.
--    Returns {enabled, duplicate, beneficiary_id, beneficiary_code}.
-- -----------------------------------------------------------------------------
create or replace function public.check_aadhaar_duplicate(p_aadhaar_number text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hash text;
  v_match record;
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  v_hash := private.aadhaar_dedup_hash(private.normalise_aadhaar(p_aadhaar_number));
  if v_hash is null then
    return jsonb_build_object('enabled', false, 'duplicate', false);
  end if;

  select b.id, b.beneficiary_code
    into v_match
    from public.beneficiaries b
   where b.aadhaar_dedup_hash = v_hash;

  return jsonb_build_object(
    'enabled', true,
    'duplicate', v_match.id is not null,
    'beneficiary_id', v_match.id,
    'beneficiary_code', v_match.beneficiary_code
  );
end;
$$;

revoke all on function public.check_aadhaar_duplicate(text) from public, anon;
grant execute on function public.check_aadhaar_duplicate(text) to authenticated;

-- -----------------------------------------------------------------------------
-- 6. Registration
--    public.register_beneficiary (SECURITY INVOKER) checks the uploaded
--    document exists under the caller's own storage RLS, then calls the
--    SECURITY DEFINER internal function, which is the ONLY way to insert a
--    beneficiary (direct INSERT is revoked below).
-- -----------------------------------------------------------------------------
create or replace function private.register_beneficiary_internal(
  p_submission_id           uuid,
  p_full_name               text,
  p_date_of_birth           date,
  p_gender                  public.gender_type,
  p_address                 text,
  p_aadhaar_number          text,
  p_aadhaar_image_path      text,
  p_mobile_number           text,
  p_has_disability          boolean,
  p_disability_details      text,
  p_household_members_count integer,
  p_husband_status          public.husband_status_type,
  p_husband_name            text,
  p_remarks                 text,
  p_consent_confirmed       boolean,
  p_consent_version         text,
  p_ocr_assisted            boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_admin      uuid := auth.uid();
  v_digits     text;
  v_hash       text;
  v_existing   record;
  v_row        record;
  v_constraint text;
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  if p_submission_id is null then
    raise exception 'A submission id is required.' using errcode = '22023';
  end if;

  -- Idempotent retry: the same form submission never creates a second row.
  select b.id, b.beneficiary_code, b.registration_date
    into v_existing
    from public.beneficiaries b
   where b.submission_id = p_submission_id;
  if found then
    return jsonb_build_object(
      'id', v_existing.id,
      'beneficiary_code', v_existing.beneficiary_code,
      'registration_date', v_existing.registration_date,
      'replayed', true
    );
  end if;

  if p_consent_confirmed is distinct from true then
    raise exception 'Consent for processing the Aadhaar document must be confirmed.'
      using errcode = '22023';
  end if;
  if p_consent_version is null or btrim(p_consent_version) = '' then
    raise exception 'The consent version is required.' using errcode = '22023';
  end if;

  if p_aadhaar_image_path is null
     or p_aadhaar_image_path <> format('beneficiaries/%s/%s.jpg', substr(p_aadhaar_image_path, 15, 4), p_submission_id)
     or substr(p_aadhaar_image_path, 15, 4) !~ '^[0-9]{4}$' then
    raise exception 'The Aadhaar document path is invalid.' using errcode = '22023';
  end if;

  if p_has_disability and (p_disability_details is null or btrim(p_disability_details) = '') then
    raise exception 'Disability details are required when disability status is Yes.'
      using errcode = '22023';
  end if;

  v_digits := private.normalise_aadhaar(p_aadhaar_number);
  v_hash   := private.aadhaar_dedup_hash(v_digits);

  if v_hash is not null then
    select b.beneficiary_code into v_existing
      from public.beneficiaries b
     where b.aadhaar_dedup_hash = v_hash;
    if found then
      raise exception 'This Aadhaar card is already registered.'
        using errcode = 'PJ001', detail = v_existing.beneficiary_code;
    end if;
  end if;

  begin
    insert into public.beneficiaries (
      full_name, date_of_birth, gender, address,
      masked_aadhaar_number, aadhaar_image_path, mobile_number,
      has_disability, disability_details, household_members_count,
      husband_status, husband_name, remarks,
      registration_date, registration_status, created_by,
      consent_recorded_at, consent_version, aadhaar_dedup_hash,
      submission_id, ocr_assisted
    )
    values (
      btrim(p_full_name),
      p_date_of_birth,
      coalesce(p_gender, 'female'),
      btrim(p_address),
      'XXXX XXXX ' || right(v_digits, 4),
      p_aadhaar_image_path,
      nullif(btrim(p_mobile_number), ''),
      coalesce(p_has_disability, false),
      case when p_has_disability then nullif(btrim(p_disability_details), '') end,
      p_household_members_count,
      p_husband_status,
      case when p_husband_status <> 'never_married' then nullif(btrim(p_husband_name), '') end,
      nullif(btrim(p_remarks), ''),
      public.today_ist(),
      'active',
      v_admin,
      now(),
      btrim(p_consent_version),
      v_hash,
      p_submission_id,
      coalesce(p_ocr_assisted, false)
    )
    returning id, beneficiary_code, registration_date into v_row;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'beneficiaries_submission_id_key' then
        -- A concurrent retry of the same submission won the race.
        select b.id, b.beneficiary_code, b.registration_date
          into v_existing
          from public.beneficiaries b
         where b.submission_id = p_submission_id;
        return jsonb_build_object(
          'id', v_existing.id,
          'beneficiary_code', v_existing.beneficiary_code,
          'registration_date', v_existing.registration_date,
          'replayed', true
        );
      elsif v_constraint = 'beneficiaries_aadhaar_dedup_hash_key' then
        raise exception 'This Aadhaar card is already registered.' using errcode = 'PJ001';
      else
        raise exception 'This Aadhaar document is already linked to another beneficiary.'
          using errcode = 'PJ002';
      end if;
  end;

  -- Discard the full number as soon as it is no longer needed.
  v_digits := null;

  insert into public.audit_logs (admin_id, action, entity_type, entity_id, details)
  values (
    v_admin,
    'register_beneficiary',
    'beneficiaries',
    v_row.id,
    jsonb_build_object(
      'ocr_assisted', coalesce(p_ocr_assisted, false),
      'duplicate_check', case when v_hash is null then 'not_configured' else 'hmac' end,
      'consent_version', btrim(p_consent_version)
    )
  );

  return jsonb_build_object(
    'id', v_row.id,
    'beneficiary_code', v_row.beneficiary_code,
    'registration_date', v_row.registration_date,
    'replayed', false,
    'duplicate_check', case when v_hash is null then 'not_configured' else 'hmac' end
  );
end;
$$;

revoke all on function private.register_beneficiary_internal(
  uuid, text, date, public.gender_type, text, text, text, text, boolean, text,
  integer, public.husband_status_type, text, text, boolean, text, boolean
) from public, anon;
grant execute on function private.register_beneficiary_internal(
  uuid, text, date, public.gender_type, text, text, text, text, boolean, text,
  integer, public.husband_status_type, text, text, boolean, text, boolean
) to authenticated;

create or replace function public.register_beneficiary(
  p_submission_id           uuid,
  p_full_name               text,
  p_date_of_birth           date,
  p_gender                  public.gender_type,
  p_address                 text,
  p_aadhaar_number          text,
  p_aadhaar_image_path      text,
  p_mobile_number           text,
  p_has_disability          boolean,
  p_disability_details      text,
  p_household_members_count integer,
  p_husband_status          public.husband_status_type,
  p_husband_name            text,
  p_remarks                 text,
  p_consent_confirmed       boolean,
  p_consent_version         text,
  p_ocr_assisted            boolean default false
)
returns jsonb
language plpgsql
volatile
security invoker
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;

  -- Runs under the caller's storage RLS: the document must really exist in the
  -- private bucket (retries of a completed submission skip this check).
  if not exists (select 1 from public.beneficiaries b where b.submission_id = p_submission_id)
     and not exists (
       select 1 from storage.objects o
        where o.bucket_id = 'aadhaar-images'
          and o.name = p_aadhaar_image_path
     ) then
    raise exception 'The Aadhaar document was not found in secure storage. Upload it again.'
      using errcode = '22023';
  end if;

  return private.register_beneficiary_internal(
    p_submission_id, p_full_name, p_date_of_birth, p_gender, p_address,
    p_aadhaar_number, p_aadhaar_image_path, p_mobile_number, p_has_disability,
    p_disability_details, p_household_members_count, p_husband_status,
    p_husband_name, p_remarks, p_consent_confirmed, p_consent_version, p_ocr_assisted
  );
end;
$$;

revoke all on function public.register_beneficiary(
  uuid, text, date, public.gender_type, text, text, text, text, boolean, text,
  integer, public.husband_status_type, text, text, boolean, text, boolean
) from public, anon;
grant execute on function public.register_beneficiary(
  uuid, text, date, public.gender_type, text, text, text, text, boolean, text,
  integer, public.husband_status_type, text, text, boolean, text, boolean
) to authenticated;

-- -----------------------------------------------------------------------------
-- 7. Tighten table privileges (RLS policies are unchanged).
--    * No direct INSERT: registration must go through register_beneficiary().
--    * UPDATE only on admin-editable columns. Identity, consent, document and
--      duplicate-detection columns cannot be altered from the API.
-- -----------------------------------------------------------------------------
revoke insert, update on public.beneficiaries from authenticated;
grant update (
  full_name, date_of_birth, gender, address, mobile_number,
  has_disability, disability_details, household_members_count,
  husband_status, husband_name, remarks, registration_status
) on public.beneficiaries to authenticated;

-- -----------------------------------------------------------------------------
-- 8. Storage: the admin may delete an Aadhaar image only when no beneficiary
--    references it. Linked documents remain undeletable.
-- -----------------------------------------------------------------------------
drop policy if exists "aadhaar-images: admin delete unreferenced" on storage.objects;
create policy "aadhaar-images: admin delete unreferenced"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'aadhaar-images'
    and (select public.is_admin())
    and not exists (
      select 1 from public.beneficiaries b where b.aadhaar_image_path = objects.name
    )
  );

notify pgrst, 'reload schema';
