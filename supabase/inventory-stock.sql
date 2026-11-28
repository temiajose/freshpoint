-- Run once in the Supabase SQL Editor.
-- Adds restock baselines and atomic stock movements used by checkout/cancellation.

alter table public.products
  add column if not exists reorder_level integer not null default 10 check (reorder_level >= 0);

create index if not exists products_reorder_level_idx
  on public.products (reorder_level)
  where is_active = true;

create or replace function public.deduct_stock(p_items jsonb)
returns table (product_id text, remaining_stock integer)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  item jsonb;
  requested integer;
  available integer;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    raise exception 'Basket is empty' using errcode = 'P0001';
  end if;

  for item in select value from jsonb_array_elements(p_items) loop
    requested := (item->>'quantity')::integer;
    if requested is null or requested < 1 then
      raise exception 'Invalid stock quantity' using errcode = 'P0001';
    end if;

    select p.stock into available
      from public.products p
      where p.id = item->>'productId' and p.is_active = true
      for update;

    if not found then
      raise exception 'Unavailable product: %', item->>'productId' using errcode = 'P0001';
    end if;
    if available < requested then
      raise exception 'Insufficient stock for %', item->>'productId' using errcode = 'P0001';
    end if;

    update public.products p
      set stock = p.stock - requested
      where p.id = item->>'productId'
      returning p.stock into available;

    product_id := item->>'productId';
    remaining_stock := available;
    return next;
  end loop;
end;
$$;

create or replace function public.restock_order_items(p_items jsonb)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  item jsonb;
  requested integer;
begin
  if p_items is null or jsonb_array_length(p_items) = 0 then
    return;
  end if;

  for item in select value from jsonb_array_elements(p_items) loop
    requested := (item->>'quantity')::integer;
    if requested is not null and requested > 0 then
      update public.products p
        set stock = p.stock + requested
        where p.id = item->>'productId';
    end if;
  end loop;
end;
$$;

revoke all on function public.deduct_stock(jsonb) from public, anon, authenticated;
revoke all on function public.restock_order_items(jsonb) from public, anon, authenticated;

grant execute on function public.deduct_stock(jsonb) to service_role;
grant execute on function public.restock_order_items(jsonb) to service_role;

notify pgrst, 'reload schema';
