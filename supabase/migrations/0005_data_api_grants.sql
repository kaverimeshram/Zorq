-- Newer Supabase projects no longer grant Data API roles access to tables created
-- by migrations. The server uses service_role; anon/authenticated get read-only
-- table access that RLS still filters. The policy-publishing function stays
-- server-only (see 0004).
grant usage on schema public to anon, authenticated, service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
grant select on all tables in schema public to anon, authenticated;
