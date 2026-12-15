-- The Glizz Lounge POS — 054: waiters can no longer see their own sales (My sales is manager-only)
-- Run in the Supabase SQL Editor. Safe to run again. Nothing else changes: managers/accountants still see sales in Reports,
-- Waiter sales and Reconciliation, and waiters still see the orders they are taking (My orders).

create or replace function my_sales(p_start date, p_end date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  if auth.uid() is null or not has_permission('close.approve') then raise exception 'not permitted'; end if;   -- managers only: waiters no longer see their own sales
  if p_start is null or p_end is null or p_end < p_start then raise exception 'choose a valid period'; end if;
  if p_end - p_start > 400 then raise exception 'choose a period of 400 days or less'; end if;

  with s as (select * from _sold_lines(p_start, p_end) where waiter_id = auth.uid()),
  by_day as (select sale_date as d, sum(line_total) as gross, count(distinct tab_id) as orders, sum(qty) as items
               from s group by 1),
  by_product as (select p.name, coalesce(c.name, 'Other') as category, sum(s.qty) as qty, sum(s.line_total) as gross
                   from s join products p on p.id = s.product_id left join categories c on c.id = p.category_id
                  group by p.id, p.name, c.name)
  select jsonb_build_object(
    'period', jsonb_build_object('start', p_start, 'end', p_end),
    'totals', jsonb_build_object('gross', coalesce((select sum(line_total) from s), 0),
                                 'orders', (select count(distinct tab_id) from s),
                                 'items', coalesce((select sum(qty) from s), 0)),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('date', d, 'gross', gross, 'orders', orders, 'items', items) order by d desc) from by_day), '[]'::jsonb),
    'top_products', coalesce((select jsonb_agg(jsonb_build_object('product', name, 'category', category, 'qty', qty, 'gross', gross) order by qty desc, name)
                                from (select * from by_product order by qty desc, name limit 15) x), '[]'::jsonb)
  ) into r;
  return r;
end $$;

notify pgrst, 'reload schema';
select has_function_privilege('authenticated','my_sales(date,date)','execute') as my_sales_found;
