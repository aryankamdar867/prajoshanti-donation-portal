-- =============================================================================
-- Lists Aadhaar documents stored WITHOUT a masking record, i.e. uploaded before
-- migration 006. Those images may show the full Aadhaar number.
-- Run in the Supabase SQL editor. Expected result before go-live: no rows.
-- =============================================================================

select b.beneficiary_code,
       b.registration_date,
       b.aadhaar_image_path
  from public.beneficiaries b
 where b.aadhaar_image_path is not null
   and b.aadhaar_image_masking is null
 order by b.created_at;

-- Also lists files in the bucket that no beneficiary references (for example
-- from abandoned registrations before cleanup existed):
select o.name, o.created_at
  from storage.objects o
 where o.bucket_id = 'aadhaar-images'
   and not exists (select 1 from public.beneficiaries b where b.aadhaar_image_path = o.name)
 order by o.created_at;

-- To deal with rows found above (test data only):
--   1. Delete the image file in the dashboard: Storage -> aadhaar-images.
--   2. Clear the link (run as the postgres role in the SQL editor):
--        update public.beneficiaries
--           set aadhaar_image_path = null
--         where beneficiary_code = 'PRA-....-.....';
--      The UPDATE is recorded in audit_logs.
