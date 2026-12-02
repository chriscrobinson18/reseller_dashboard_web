-- unlink_sale_from_item: undo link_sale_to_item / record_sale's FIFO depletion
-- for one sale. Added 2026-12-03 so a sale linked to the wrong item (or to the
-- wrong lots) can be unlinked and linked again from the Sale panel.
--
-- Every unit the sale took goes back to the lot it came from (the
-- inventory_movements rows are the record of which lots), the movements are
-- deleted, and sales.item_id is cleared. The sale itself, its money fields and
-- its transactions are untouched: Schedule C income does not change, only the
-- sale's cost of goods sold (it has none until it is linked again).
--
-- Refuses:
--   * trade sales (the trade owns its legs);
--   * a sale with an in-app return that put units back (undo the return
--     first, or reverse_return would later re-deplete a sale with no item);
--   * a restore that would push a lot above its purchased quantity.
-- A fully refunded sale whose units were out (buyer kept it / lost) keeps that
-- decision: it becomes "kept, link needed" (inventory_status 'oversold' with no
-- units, see resolve_sale_refund v2). Any other sale becomes 'ok' / unlinked.
--
-- SECURITY INVOKER: runs under the caller's RLS. Owner-reviewed sales and
-- lots stay protected by the owner_review_lock triggers (only the owner's app
-- session can unlink them).

create or replace function public.unlink_sale_from_item(p_sale_id uuid)
returns jsonb
language plpgsql
security invoker
set search_path = public
as $$
declare
  s record;
  m record;
  v_restored integer := 0;
  v_lots integer := 0;
begin
  select * into s from sales where id = p_sale_id and deleted_at is null for update;
  if not found then raise exception 'Sale not found'; end if;
  if s.trade_id is not null then raise exception 'Trade sales are handled by the trade'; end if;
  if coalesce(s.refunded_quantity, 0) > 0
     and exists (select 1 from returns where sale_id = p_sale_id and quantity > 0) then
    raise exception 'This sale has a return that put units back; undo the return (Edit Return) first';
  end if;

  for m in
    select mv.id, mv.inventory_lot_id, mv.quantity
      from inventory_movements mv
     where mv.sale_id = p_sale_id
     order by mv.inventory_lot_id
       for update
  loop
    update inventory_lots
       set quantity_remaining = quantity_remaining + m.quantity
     where id = m.inventory_lot_id
       and quantity_remaining + m.quantity <= quantity_purchased;
    if not found then
      raise exception 'Lot % would exceed its purchased quantity; fix the lot first', m.inventory_lot_id;
    end if;
    delete from inventory_movements where id = m.id;
    v_restored := v_restored + m.quantity;
    v_lots := v_lots + 1;
  end loop;

  update sales
     set item_id = null,
         inventory_status = case when return_status = 'full' then 'oversold' else 'ok' end
   where id = p_sale_id;

  return jsonb_build_object('units_restored', v_restored, 'movements_removed', v_lots);
end;
$$;

revoke all on function public.unlink_sale_from_item(uuid) from public, anon;
grant execute on function public.unlink_sale_from_item(uuid) to authenticated;
