-- =============================================================================
-- Migration 003: Private storage bucket for Aadhaar card images
-- =============================================================================
-- * The bucket is PRIVATE: no public URLs. The frontend must use short-lived
--   signed URLs (createSignedUrl) to display an image.
-- * Only the administrator can read, upload or replace objects.
-- * No delete policy: images linked to beneficiaries are retained.
-- =============================================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'aadhaar-images',
  'aadhaar-images',
  false,
  5242880, -- 5 MB
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public             = false,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create policy "aadhaar-images: admin read"
  on storage.objects for select
  to authenticated
  using (bucket_id = 'aadhaar-images' and (select public.is_admin()));

create policy "aadhaar-images: admin upload"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'aadhaar-images' and (select public.is_admin()));

create policy "aadhaar-images: admin update"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'aadhaar-images' and (select public.is_admin()))
  with check (bucket_id = 'aadhaar-images' and (select public.is_admin()));
