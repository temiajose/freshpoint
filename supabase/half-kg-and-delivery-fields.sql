-- Half-kg quantities + delivery/payment fields.
-- Run in Supabase SQL editor.

alter table public.products
  alter column stock type numeric(10,2) using stock::numeric(10,2);

alter table public.order_items
  alter column quantity type numeric(10,2) using quantity::numeric(10,2);

alter table public.orders
  add column if not exists payment_method text,
  add column if not exists delivery_area text,
  add column if not exists landmark text,
  add column if not exists delivery_time text,
  add column if not exists delivery_note text;

-- Update stock RPCs to accept numeric quantities if they exist.
-- (Re-create deduct_stock/restock_order functions manually if your project uses them.)
