-- Owner-set display names (2026-12-03). Purely additive.
--
-- sales.custom_name: what the owner calls the sale. Marketplace re-imports
-- refresh sales.item_name from the platform report (_shared/salesImport.ts),
-- so a rename written to item_name would be undone; this column is never
-- written by an import.
--
-- transactions.custom_merchant: the owner's name for a transaction. Plaid
-- sync replaces merchant on modified / pending->posted rows
-- (_shared/plaidSync.ts); this column is never written by a sync. The
-- original merchant stays as the bank descriptor, and matching logic
-- (category rules, net-zero pairing, tie-out) keeps reading it.
--
-- The app shows custom_* when set (saleDisplayName / merchantDisplayName in
-- src/lib/utils.ts) and searches both.

alter table public.sales add column if not exists custom_name text;
alter table public.transactions add column if not exists custom_merchant text;

comment on column public.sales.custom_name is
  'Owner-set display name. Never written by imports. Shown instead of item / listing name when set.';
comment on column public.transactions.custom_merchant is
  'Owner-set display name. Never written by Plaid sync. merchant keeps the bank descriptor for matching.';
