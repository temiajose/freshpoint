-- The signup/login APIs no longer depend on these RPCs, but leaving them
-- executable by anon lets anyone map a username to an email address.
-- Run this in the Supabase SQL editor if the grants were reset by schema.sql.

revoke all on function public.username_exists(text) from public, anon, authenticated;
revoke all on function public.login_identifier_for_username(text) from public, anon, authenticated;
revoke all on function public.login_identifier_for_phone(text) from public, anon, authenticated;

grant execute on function public.username_exists(text) to service_role;
grant execute on function public.login_identifier_for_username(text) to service_role;
grant execute on function public.login_identifier_for_phone(text) to service_role;
