-- The parts of a Supabase database that the migrations expect. For local testing only.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;
create role authenticator login password 'test' noinherit;
grant anon, authenticated, service_role to authenticator;
create schema auth;
create function auth.uid() returns uuid language sql stable
as $$ select nullif(current_setting('request.jwt.claims', true)::jsonb->>'sub', '')::uuid $$;
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated;
-- Supabase grants table access broadly and relies on row level security.
alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated;
