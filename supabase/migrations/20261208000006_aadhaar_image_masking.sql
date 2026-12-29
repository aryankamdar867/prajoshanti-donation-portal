-- =============================================================================
-- Migration 006: Aadhaar image masking
-- =============================================================================
-- Stored Aadhaar photographs must have the first eight digits of the Aadhaar
-- number masked IN THE BROWSER before upload (src/services/masking). The
-- database cannot inspect image pixels, so it records and enforces the
-- declared masking method for every newly stored document:
--   'auto'   - located by OCR, masked, and verified by re-reading the image
--   'manual' - masked by the administrator in the on-screen editor, verified
--              by re-reading, and confirmed by the administrator
-- register_beneficiary() gains a required p_image_masking parameter.
-- =============================================================================

alter table public.beneficiaries
  add column if not exists aadhaar_image_masking text;

comment on column public.beneficiaries.aadhaar_image_masking is
  'How the first 8 Aadhaar digits were hidden on the stored image: auto (OCR-located and verified) or manual (admin-drawn, verified and confirmed).';

alter table public.beneficiaries
  add constraint beneficiaries_image_masking_values
    check (aadhaar_image_masking is null or aadhaar_image_masking in ('auto', 'manual'));

-- Every newly stored document must declare its masking. NOT VALID so rows
-- created before this migration (which have no masking record) are reported
-- by supabase/setup/find_unmasked_documents.sql instead of failing here.
alter table public.beneficiaries
  add constraint beneficiaries_document_must_be_masked
    check (aadhaar_image_path is null or aadhaar_image_masking is not null) not valid;

-- (No UPDATE grant: the masking record cannot be changed through the API.)

-- -----------------------------------------------------------------------------
-- Replace the registration functions with versions that require the masking
-- method. The old signatures are dropped so they can no longer be called.
-- -----------------------------------------------------------------------------
drop function if exists public.register_beneficiary(
  uuid, text, date, public.gender_type, text, text, text, text, boolean, text,
  integer, public.husband_status_type, text, text, boolean, text, boolean
);
drop function if exists private.register_beneficiary_internal(
  uuid, text, date, public.gender_type, text, text, text, text, boolean, text,
  integer, public.husband_status_type, text, text, boolean, text, boolean
);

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
  p_ocr_assisted            boolean,
  p_image_masking           text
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

  if p_image_masking is null or p_image_masking not in ('auto', 'manual') then
    raise exception 'The Aadhaar document must be masked before it is stored.'
      using errcode = '22023';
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
      masked_aadhaar_number, aadhaar_image_path, aadhaar_image_masking, mobile_number,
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
      p_image_masking,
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
      'consent_version', btrim(p_consent_version),
      'image_masking', p_image_masking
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
  integer, public.husband_status_type, text, text, boolean, text, boolean, text
) from public, anon;
grant execute on function private.register_beneficiary_internal(
  uuid, text, date, public.gender_type, text, text, text, text, boolean, text,
  integer, public.husband_status_type, text, text, boolean, text, boolean, text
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
  p_ocr_assisted            boolean,
  p_image_masking           text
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
    p_husband_name, p_remarks, p_consent_confirmed, p_consent_version,
    p_ocr_assisted, p_image_masking
  );
end;
$$;

revoke all on function public.register_beneficiary(
  uuid, text, date, public.gender_type, text, text, text, text, boolean, text,
  integer, public.husband_status_type, text, text, boolean, text, boolean, text
) from public, anon;
grant execute on function public.register_beneficiary(
  uuid, text, date, public.gender_type, text, text, text, text, boolean, text,
  integer, public.husband_status_type, text, text, boolean, text, boolean, text
) to authenticated;

notify pgrst, 'reload schema';
