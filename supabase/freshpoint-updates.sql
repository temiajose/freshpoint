-- FreshPoint updates (run in Supabase SQL editor)
-- Safe to run more than once (IF NOT EXISTS / USING casts).

-- 1) Half-kg quantities (allows 0.5, 1.5 etc.)
alter table public.products
  alter column stock type numeric(10,2) using stock::numeric(10,2);

alter table public.order_items
  alter column quantity type numeric(10,2) using quantity::numeric(10,2);

-- If you have stock RPC functions (deduct_stock / restock_order) that were
-- created with integer types, recreate them to accept numeric. Example:
-- (only run if these functions exist in your project)
-- create or replace function public.deduct_stock(p_items jsonb)
-- returns void language plpgsql security definer as $$
-- declare it jsonb;
-- begin
--   for it in select * from jsonb_array_elements(p_items) loop
--     update public.products
--       set stock = stock - (it->>'quantity')::numeric
--     where id = (it->>'productId')::text
--       and is_active = true
--       and stock >= (it->>'quantity')::numeric;
--     if not found then raise exception 'insufficient stock'; end if;
--   end loop;
-- end; $$;

-- 2) Delivery / payment fields on orders
alter table public.orders
  add column if not exists payment_method text,
  add column if not exists delivery_area text,
  add column if not exists landmark text,
  add column if not exists delivery_time text,
  add column if not exists delivery_note text;

-- 3) Vendor / trust details on products
alter table public.products
  add column if not exists vendor_name text,
  add column if not exists vendor_photo text,
  add column if not exists vendor_note text;
