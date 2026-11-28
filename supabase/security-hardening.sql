-- Run this in the Supabase SQL editor after schema.sql, audit-logging.sql and
-- login-rate-limit.sql. It removes public access to identity lookup RPCs,
-- prevents client-side role changes on profiles, and adds atomic OTP checks.

revoke all on function public.username_exists(text) from public, anon, authenticated;
revoke all on function public.login_identifier_for_username(text) from public, anon, authenticated;
revoke all on function public.login_identifier_for_phone(text) from public, anon, authenticated;
grant execute on function public.username_exists(text) to service_role;
grant execute on function public.login_identifier_for_username(text) to service_role;
grant execute on function public.login_identifier_for_phone(text) to service_role;

create or replace function public.guard_profile_role()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role is distinct from old.role
     and coalesce(auth.jwt() -> 'app_metadata' ->> 'role', '') <> 'admin' then
    raise exception 'Role changes require admin access';
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_role on public.profiles;
create trigger profiles_guard_role
  before update on public.profiles
  for each row execute function public.guard_profile_role();

revoke all on function public.guard_profile_role() from public, anon, authenticated;
grant execute on function public.guard_profile_role() to service_role;

create or replace function public.consume_otp_attempt(
  p_table text,
  p_email text,
  p_code_hash text,
  p_max_attempts integer default 5
)
returns table (valid boolean, attempts_remaining integer, payload jsonb)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_email text := lower(p_email);
  v_lock_key text := p_table || ':' || v_email;
  v_row record;
  v_attempts integer;
begin
  perform pg_advisory_xact_lock(hashtextextended(v_lock_key, 0));

  if p_table = 'email_confirmations' then
    select * into v_row from public.email_confirmations where email = v_email;
  elsif p_table = 'password_resets' then
    select * into v_row from public.password_resets where email = v_email;
  else
    raise exception 'Unsupported OTP table';
  end if;

  if not found or v_row.attempts >= p_max_attempts or v_row.expires_at < v_now then
    return query select false, 0, '{}'::jsonb;
    return;
  end if;

  if v_row.code_hash <> p_code_hash then
    v_attempts := v_row.attempts + 1;
    if p_table = 'email_confirmations' then
      update public.email_confirmations set attempts = v_attempts where email = v_email;
    else
      update public.password_resets set attempts = v_attempts where email = v_email;
    end if;
    return query select false, greatest(p_max_attempts - v_attempts, 0), '{}'::jsonb;
    return;
  end if;

  if p_table = 'email_confirmations' then
    delete from public.email_confirmations where email = v_email;
  else
    delete from public.password_resets where email = v_email;
  end if;

  return query select true, p_max_attempts - v_row.attempts, to_jsonb(v_row);
end;
$$;

revoke all on function public.consume_otp_attempt(text, text, text, integer) from public, anon, authenticated;
grant execute on function public.consume_otp_attempt(text, text, text, integer) to service_role;
