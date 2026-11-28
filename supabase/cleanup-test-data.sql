-- Run in the Supabase SQL editor after a regression/test run.
-- Removes generated behaviour, notification and staff activity events.
-- Users, profiles, products, orders and website settings are left untouched.

delete from public.audit_logs;
