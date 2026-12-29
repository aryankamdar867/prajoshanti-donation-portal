-- =============================================================================
-- OPTIONAL: enable Aadhaar duplicate detection (keyed HMAC)
-- =============================================================================
-- Run this ONCE in the Supabase SQL editor, after migration 005, and only after
-- your organisation has confirmed that storing a keyed HMAC of the Aadhaar
-- number is legally and operationally appropriate for the programme.
--
-- What it does
--   * Generates a random 256-bit key INSIDE the database and stores it,
--     encrypted, in Supabase Vault under the name 'aadhaar_dedup_key'.
--   * The key is never printed, never sent to the browser and never placed in
--     any environment variable.
--   * From then on, register_beneficiary() stores HMAC-SHA256(number, key) and
--     rejects a second registration of the same Aadhaar number.
--
-- Important
--   * Registrations made BEFORE this script runs have no HMAC and cannot be
--     matched against.
--   * If the key is deleted or changed, existing HMACs no longer match new ones.
--     Do not rotate the key without a re-registration/migration plan.
--   * Never run "select decrypted_secret from vault.decrypted_secrets" in a
--     shared screen or save its output.
-- =============================================================================

do $$
begin
  if exists (select 1 from vault.secrets where name = 'aadhaar_dedup_key') then
    raise notice 'aadhaar_dedup_key already exists - nothing to do.';
  else
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'aadhaar_dedup_key',
      'Prajoshanti: HMAC key for Aadhaar duplicate detection. Do not rotate or delete.'
    );
    raise notice 'aadhaar_dedup_key created.';
  end if;
end;
$$;

-- Verify (shows only whether the key exists, never its value):
select name, created_at from vault.secrets where name = 'aadhaar_dedup_key';
