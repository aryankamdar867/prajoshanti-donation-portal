-- Minimal stand-ins for the parts of a Supabase project that the migrations
-- depend on, so the real migration files can be executed in PGlite.
-- NOT used in production.

create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema extensions;
create schema auth;
create schema storage;
create schema vault;

grant usage on schema public, auth, storage, extensions to anon, authenticated;

-- auth -----------------------------------------------------------------------
create table auth.users (
  id    uuid primary key,
  email text
);

create function auth.uid()
returns uuid
language sql
stable
as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;

grant execute on function auth.uid() to anon, authenticated;

-- storage --------------------------------------------------------------------
create table storage.buckets (
  id                 text primary key,
  name               text not null,
  public             boolean default false,
  file_size_limit    bigint,
  allowed_mime_types text[]
);

create table storage.objects (
  id        uuid primary key default gen_random_uuid(),
  bucket_id text references storage.buckets (id),
  name      text not null,
  owner     uuid,
  unique (bucket_id, name)
);

alter table storage.objects enable row level security;
grant select, insert, update, delete on storage.objects to authenticated;

-- vault ----------------------------------------------------------------------
create table vault.secrets (
  name   text primary key,
  secret text not null
);

create view vault.decrypted_secrets as
  select name, secret as decrypted_secret from vault.secrets;
