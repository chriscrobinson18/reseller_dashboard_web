-- Purchase credits for returned items (2026-12-02).
--
-- A refund applied to a purchase is stored as an inventory_lot_transactions
-- row pointing at the refund (sign comes from the transaction; see
-- docs/features/inventory.md#purchase-credits). When the refund is for units
-- that were sent back, the link also records:
--   returned_quantity  units taken out of the lot by this refund
--   return_fee         cost of those units the refund didn't cover (e.g. a
--                      restocking fee): an expense, kept out of inventory
-- Both are needed to show the return and to undo it exactly.
--
-- Additive only: existing rows get 0, older clients ignore the columns.

alter table public.inventory_lot_transactions
  add column if not exists returned_quantity integer not null default 0,
  add column if not exists return_fee numeric not null default 0;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'inventory_lot_transactions_returned_quantity_check') then
    alter table public.inventory_lot_transactions
      add constraint inventory_lot_transactions_returned_quantity_check check (returned_quantity >= 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'inventory_lot_transactions_return_fee_check') then
    alter table public.inventory_lot_transactions
      add constraint inventory_lot_transactions_return_fee_check check (return_fee >= 0);
  end if;
end $$;

comment on column public.inventory_lot_transactions.returned_quantity is
  'Units this refund took out of the lot (returned to the seller). 0 for charges and price adjustments.';
comment on column public.inventory_lot_transactions.return_fee is
  'Cost of the returned units the refund did not cover (restocking fee): expensed, not inventory. 0 otherwise.';
