-- The parts of a Supabase database the migration relies on, for a plain Postgres.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create schema extensions;
create schema auth;
grant usage on schema public, extensions, auth to anon, authenticated, service_role;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  is_anonymous boolean not null default false,
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  banned_until timestamptz
);
alter table auth.users enable row level security;
create function auth.uid() returns uuid language sql stable as $$
  select nullif(coalesce(current_setting('request.jwt.claims', true), '{}')::jsonb ->> 'sub', '')::uuid
$$;
grant execute on function auth.uid() to anon, authenticated;
-- like Supabase's `postgres` role: no superuser, but past RLS and free to use auth.users
create role migrator login bypassrls password 'test';
grant create on database postgres to migrator;
grant all on schema public, extensions to migrator;
grant usage on schema auth to migrator;
grant all on auth.users to migrator;
-- what Supabase does: new objects in public are open to the API roles
alter default privileges for role migrator in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges for role migrator in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges for role migrator in schema public grant all on sequences to anon, authenticated, service_role;
