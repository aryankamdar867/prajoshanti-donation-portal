-- =============================================================================
-- One-time setup: register the single authorised administrator.
-- =============================================================================
-- 1. In the Supabase dashboard go to Authentication -> Users -> "Add user"
--    and create the admin with an email + strong password (tick "Auto confirm").
-- 2. Replace the email below and run this script in the SQL editor.
--
-- The portal only grants access to the account listed in public.admin_users.
-- Only ONE admin row is allowed (enforced by a unique index). To transfer
-- access to a different account, delete the existing row first:
--   delete from public.admin_users;
-- =============================================================================

insert into public.admin_users (user_id)
select id
  from auth.users
 where email = lower('admin@example.org')   -- <-- change this
on conflict (user_id) do nothing;

-- Verify:
select au.user_id, u.email, au.created_at
  from public.admin_users au
  join auth.users u on u.id = au.user_id;
