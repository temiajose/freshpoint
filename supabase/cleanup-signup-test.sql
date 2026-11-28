-- Remove only the temporary accounts created while diagnosing the signup RPC failure.
-- Real customers and their activity are left untouched.

delete from public.audit_logs
where actor_email like 'signup-check-%@example.com'
   or actor_email like 'signup-check-%@freshpointltd.com'
   or actor_email in ('other-8402726@example.com', 'other-8455625@example.com');

delete from public.email_confirmations
where email like 'signup-check-%@example.com'
   or email like 'signup-check-%@freshpointltd.com'
   or email in ('other-8402726@example.com', 'other-8455625@example.com');
