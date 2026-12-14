-- create_policy_version_atomic runs as SECURITY DEFINER and bypasses RLS.
-- Only the server (service_role) may call it; Supabase grants EXECUTE on new
-- functions to anon/authenticated by default, which would let anyone holding the
-- public anon key publish a treasury policy without a Chair signature.
alter function public.create_policy_version_atomic(uuid, integer, numeric, numeric, numeric, numeric, numeric, integer, integer, numeric, numeric, numeric, boolean, jsonb, jsonb, jsonb, text, text)
  set search_path = public, pg_temp;

revoke execute on function public.create_policy_version_atomic(uuid, integer, numeric, numeric, numeric, numeric, numeric, integer, integer, numeric, numeric, numeric, boolean, jsonb, jsonb, jsonb, text, text)
  from public, anon, authenticated;

grant execute on function public.create_policy_version_atomic(uuid, integer, numeric, numeric, numeric, numeric, numeric, integer, integer, numeric, numeric, numeric, boolean, jsonb, jsonb, jsonb, text, text)
  to service_role;
