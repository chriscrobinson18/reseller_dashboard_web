# Books cleanup — start here

Last updated 2026-11-13. Scope: Schedule C accuracy for tax years **2025 (amended return)** and **2026 (filing)**; 2024 is out of scope except where a 2024 sale or purchase affects 2025. Per-item sale ↔ inventory linking is not required for past years.

Read this, then the open items in [`TASKS.md`](../TASKS.md) "Books cleanup", then [reconciliation.md](reconciliation.md) (how each platform reconciles) and [operations.md](operations.md) (how to work against production). This repo is **public**: never put amounts, merchant names, account numbers, order numbers or personal names in commits, docs or code comments. Running totals belong in chat only.

## Working rules (owner's standing instructions)

- **Branch:** work on the session's feature branch; release by fast-forwarding `main` (Vercel deploys `main`) when the owner approves. No PR unless asked.
- **Approval first** for any production data write, migration or edge-function deploy, proposed in batches with a reason per item. Procedure: [operations.md](operations.md#data-writes-production).
- **Validate every number twice:** recompute totals a second way before reporting.
- **AI-made data writes** set `review_status = 'ai_reviewed'`; rows the owner marked `owner_reviewed` are locked (the database refuses changes; list them for the owner instead).
- Rows sharing date + amount + merchant are genuine repeat charges: categorize, never delete.

## Decision log

| Date | Topic | Decision |
|---|---|---|
| 2026-11-09 | Income | **From the Sales tab only** (`sales` rows): gross on Line 1, refunds on Line 2, fees on Line 10, platform-deducted labels on Line 27a. Implementation: [categories.md](categories.md#sales-based-income-2026-11-09). |
| 2026-11-09 | Settlements | **Insurance only:** the year-end tie-out proves every sale is recorded. Per-deposit linking dropped (preparers don't require it). |
| 2026-11-09 | Inventory method | **Traditional (§471):** Part III = beginning + purchases − ending with stored year-end values ([features/dashboard.md](features/dashboard.md#part-iii-cost-of-goods-sold--traditional-method-built-2026-11-09)). |
| 2026-11-09 | Marketplace deposits | eBay, Amazon, TCGplayer deposits are always `settlement`. Income for a month whose sales aren't imported is missing until the import happens. |
| 2026-11-20 | Trades | A trade is a sale of the given items at FMV (Line 1, Sales tab) plus a purchase of the received items at FMV (Part III). The trade's positive rows (non-cash leg and cash received) are `settlement`, never income; cash paid is `cost_of_goods`. Existing trade rows re-tagged from `payout`; Schedule C totals unchanged (they were already skipped as sale-derived). |
| 2026-11-10 | Every other deposit | **No bank deposit is income.** Each is `settlement` (with a `platform` label so the tie-out shows it), `transfer` (own money) or `personal`, even before its sales are recorded; the tie-out is the worklist and income is understated until Phase 3 records the sales. Replaces the earlier "record the sales first, then re-tag" rule. Rare non-sale business income (platform bonuses) may still be tagged `payout` deliberately. |
| 2026-11-09 | Owner's money (going forward) | Deposit all business money first, then pay yourself from the bank. Venmo is personal-only. Bank accounts in the app are business-only. Personal spending of business money before it's deposited is an owner's draw: not deductible, and it doesn't reduce income. |
| 2026-11-09 | Card refunds | Re-tag to the original purchase's category (usually cost of goods) so they net. |
| 2026-11-09 | Card cash-back | Custom category "Credit Card Rewards" (Line 27a), a reduction of expenses (the purchases that earned it were deducted). |
| 2026-11-09 | Custom categories | "Memberships" (Line 27a; refunds use the same category; merchants selling both goods and memberships get no auto-rule), "Tech & Dev Tools" (Line 27a; deliberately not "R&D", which is a separate §174 regime), "Software & Subscriptions" (Line 27a). See [categories.md](categories.md#custom-categories-in-use). |
| 2026-11-09 | Card payments, wallet cash-outs | Credit-card payments → `transfer` (sync rule). PayPal / Cash App cash-outs → `settlement` (sync rule). |
| 2026-11-09 | eBay | Order Earnings (`sales`) is authoritative for fees and labels; promoted-listing fees are sale fees (Line 10), already in `sales.fees`. The Transaction Report is audit detail. |
| 2026-11-12 | Inventory lots from order emails | Create lots only when each item's subtotal can be read or derived from the order email (foreign-currency orders count: their prices give the ratio). Lot costs sum **exactly** to the charge, split by item price ratio (tax, shipping, FX included proportionally). Otherwise skip; the charge stays under Expenses → "Cost of goods without lots". Rules in [features/inventory.md](features/inventory.md#lot-data-rules-books-cleanup). |
| 2026-11-12 | Duplicate items | Merge duplicate items only when their lots come from distinct charges. |
| 2026-11-12 | Sales ↔ lots | Fully refunded sales are never linked (no unit left inventory). |
| 2026-11-12 | Charge/refund pairs | Same merchant + same amount + refund within 90 days → net-zero pair. Pairs reaching into 2024 are left out (a 2025 refund of a 2024 purchase correctly reduces 2025 cost of goods). |
| 2026-12-02 | Store-credit refunds | A refund paid as store credit / gift card never reaches the bank. Book it as two manual `cost_of_goods` rows: **+credit** on the day it was issued (applied to the original purchase, e.g. as a return) and **−credit** on the day it was spent (a second funding source for the new purchase's lots). Purchases then land in the right years and lots carry their true cost. |
| 2026-12-02 | Credit-line purchases (PayPal Credit) | Payments to the credit line are `transfer`. The purchases themselves are only on the line's statements, so each is added as a manual `cost_of_goods` row ("PayPal Credit (not in bank feed)") with its lots. Statements Dec 2024 – Sep 2025 processed; every statement balances and chains. |
| 2026-12-02 | Launch / raffle fees (EQL "Run Fair") | A fee charged on a **win** is part of that item's cost: keep `cost_of_goods` and add it to the item's lot (Add cost → Other, linked to the charge). A fee on a loss is Other expenses (Line 27a). |
| 2026-12-02 | Storage-unit auctions | One lot per unit funded by every payment for it (online buyer premium, bid paid at the facility (card or cash), mover); then a breakdown into the items pulled out. Cash and mover payments are manual `cost_of_goods` rows. |
| 2026-12-02 | Grading fee on a card sold the same year | Attribute the grading charge to the sale (profit-only attribution) instead of building a lot just for it; never both. A standalone "grading fees" lot is wrong (phantom inventory). |
| 2026-12-02 | Free items / gift-with-purchase | Owner: items received free are carried at $0 (all purchase cost stays on the paid item). |
| 2026-12-02 | Returned items | Same flow as purchase credits: the refund is applied to its purchase with the units sent back; they leave the lot at cost, and any shortfall (restocking fee) stays an expense, not inventory. Schedule C unchanged. [features/inventory.md](features/inventory.md#purchase-credits) |
| 2026-12-01 | Price matches / kept-goods partial refunds | **Purchase credit:** the refund stays `cost_of_goods` and is applied to its purchase's lots, lowering their cost so sale profit is right (purchase allowance, Reg. §1.471-3(b)). Schedule C unchanged. Returned units instead reduce the lot's quantity. [features/inventory.md](features/inventory.md#purchase-credits) |
| 2026-11-13 | Review markers | `ai_reviewed` / `owner_reviewed` on transactions, sales and lots; owner-reviewed rows are locked at the database ([supabase-schema.md](supabase-schema.md#review-markers-review_status-added-2026-11-13)). |
| 2026-11-13 | Money outside the bank feed | Payouts that landed in accounts the app doesn't sync are added by hand as `settlement` rows from the platform's payout history and receipt emails (convention in [reconciliation.md](reconciliation.md#manual-entries-for-money-outside-the-bank-feed)). Replaces waiting for statements. |
| 2026-11-13 | Refunds of prior-year sales | Deducted in the year paid (the sale was in that earlier year's income); 2024 not amended. |
| 2026-11-13 | eBay charges to card/bank | `settlement` (platform `ebay`), not an expense: the refund/label/fee they fund is already deducted via the Sales tab. |
| 2026-11-13 | eBay store subscription | Counted from the Transaction Report rows themselves (Line 10). **Store rows only**: no other report row without an order number is counted; the tie-out flags unaccounted rows as ghosts instead. |
| 2026-11-20 | Lots skill vs. net-zero pairs | `/add-cogs-lots` skips every net-zero pair: already-paired charges and charges with an exact refund get no lots and no pairing writes; they're listed for the owner. Pairing stays a separate step ([features/inventory.md](features/inventory.md#lot-data-rules-books-cleanup)). |

## Open questions for the preparer

- Is the Line 1 / Line 2 presentation (gross including full returns, refunds on Line 2) what they want? It matches 1099-K gross.
- Is a few-percent annual timing difference between payouts and recorded sales acceptable with a written explanation?
- Credit card rewards: reduce expenses (current) or exclude?
- After closing 2025: amend (1040-X) or not?

## Where things stand (2026-11-13)

Everything below is merged to `main` and live.

- **Plaid sync:** on-demand and daily cron share `_shared/plaidSync.ts`; settlement classification only on deposit accounts; Phase 1 categorization of 2025–26 spending complete.
- **Sales-based income**, **Part III (traditional)** with lot-based estimates, Dashboard with cost of goods sold separated from expenses and inventory on hand.
- **Year-End Tie-Out:** eBay and Amazon reconcile line by line against their reports (payouts matched to the bank; ghost check); TCGplayer by payout timing; in-person sales by payment method. Status:
  - eBay and Amazon 2026: explained by the report.
  - eBay 2025: one small flag (labels for orders sold in December 2024). Amazon 2025: refunds of 2024 sales, now booked in 2025.
  - TCGplayer: ties apart from December-to-January timing and one cancelled payout (TASKS.md).
  - **Wallet deposits (PayPal, Zelle, Cash App, Venmo) without recorded sales: the main open item** (Phases 2–3).
- **Imports:** every import card is re-upload safe; eBay Transaction Report import fixed (books exactly eBay's Net amount per row).

## Where things stand (2026-12-02)

- **2024 ending inventory** is stored as filed on the 2024 return (Part III beginning for 2025). The 2025 cost sheet suggests the filed figure missed one low-value item; immaterial, noted for the preparer.
- **2026 cost of goods reviewed by the owner**; every 2026 purchase that should have lots has them (worklists read 0 without lots / 0 partly linked). 2025 cost of goods is next.
- **New app features live:** purchase credits & returns from a refund (`Apply to a purchase`), lot worklists that ignore deleted lots / breakdown cards / report copies, Expenses header totals over the visible rows.
- **Owner's 2025 cost & sales sheet** (kept outside the repo) is the source for 2025 in-person sales, purchases without emails and breakdowns. Its eBay/Amazon rows were cross-checked against the app by order number: prices identical; every money difference explained, with the app the more complete side.
- **Next steps checklist:** [books-next-steps.md](books-next-steps.md).

## Production change history

Counts only; backups of every change were kept privately.

- **2026-11-09** — Legacy iOS category tags re-tagged onto real Schedule C lines; card payments → transfer; wallet cash-outs → settlement; personal cards removed (sync off, rows deleted). Phase 1: every 2025–26 business transaction categorized, batched by merchant with owner approval; category rules for repeat single-category merchants. Plaid: sync logic shared, deposit-account-only settlements, cron made async, old eBay API cron removed, full resync (0 duplicate IDs).
- **2026-11-10** — All remaining income-tagged deposits re-tagged (`settlement` with platform, or `transfer`). Health check: same-day identical charges kept (genuine); suspected cron duplicates were separate accounts. Row-cap bug fixed.
- **2026-11-12** — 57 charge/refund net-zero pairs. Inventory lots created for 2025 and 2026 cost-of-goods charges matched to order emails (each charge's lots sum to the charge). Sales linked to lots in several rounds (oldest units first, presale window, refunded sales excluded). Lot purchase dates backfilled from their charges. Duplicate items merged (no shared charges). `link_sale_to_item` RPC.
- **2026-11-13** — Review markers (migration + backfill of the cleanup work). Split payments columns. TCGplayer: missing payouts added from the payout history, refunds missing from the order import fixed by hand from the order export. Amazon: a mis-tagged payout re-tagged; refunds of 2024 sales added to 2025. eBay: Transaction Report import fixed, existing rows re-keyed, files re-imported (only missing rows added); card/bank charges re-tagged `settlement`; store subscription counted from the report.
- **2026-11-20** — Trade income rows re-tagged `payout` → `settlement` (non-cash legs and the one cash-received row); `recordTrade` now writes `settlement`; tie-out settlement-deposit queries skip trade rows. Line 1 and Part III verified unchanged before/after.
- **2026-11-20** — Refund review with the new net-zero matcher: 23 charge/refund pairs whose amounts cancel exactly within the same tax year were paired (2024: 19, 2025: 1, 2026: 3). Two of them changed Schedule C purchases, because the refund had been tagged `transfer` or `payout`; the rest already netted inside cost of goods. Two lots for goods that were refunded and never sold were soft-deleted (one was a membership recorded as inventory). Left unpaired on purpose: charge/refund pairs that straddle a year end (the refund reduces the next year's purchases, which is correct on the cash method); exact-amount coincidences against card payments and transfers.
- **2026-11-20** — Refunded but kept (owner confirmed): a 2025 order was fully refunded while the goods were kept and later sold. The charge and refund are paired net zero (no change to Schedule C; they already netted). The lots' `unit_cost` and `initial_unit_cost` are set to 0 and their charge allocations to 0, so the sales carry a $0 cost basis. Rule for future cases: refund kept, so pair the charge with the refund and zero the lot cost; do not delete the lot.
- **2026-11-23** — Returns: `record_return` redeployed (an in-app return no longer stacks on a refund the platform import already recorded). Two sales whose refund had been doubled were corrected to match their return records (Line 2 overstated before the fix). `transactions.profit_sale_id` added (profit-only attribution; no Schedule C effect).
- **2026-11-24** — Amazon/Mercari sync v7 deployed: imported sales now carry the gross price with refunds on `refunded_amount` (Line 1 gross / Line 2 refund) instead of a price net of refunds. Four Amazon sales corrected (three fully refunded orders that showed a $0 price, and one order whose later full refund, confirmed by the owner from Seller Central, wasn't in an imported report yet). The return record of one of them was set to its refund. Net income changed only by that later refund.
- **2026-12-01** — PayPal statements for 2025–2026 imported, then fully removed the same day at the owner's request: the owner will record PayPal Credit purchases by hand (reconciliation.md "PayPal Credit"). No PayPal rows from that import remain.
- **2026-12-01** — Purchase-credit feature released (refund applied to a purchase lowers its lots' cost). 2024 ending inventory entered from the filed return.
- **2026-12-02** — Returned-items release: migration `20261202120000_lot_link_returns.sql` (two additive columns on `inventory_lot_transactions`) applied before the app release. Expenses worklist / header fixes released.
- **2026-12-02** — Data (counts only; backups kept privately): a store-credit refund booked as two manual rows (2025 credit issued, applied as a full return closing one lot; 2026 credit spent, funding two lots at their true cost); two storage-auction units set up as funded lots (two manual rows: a cash payment and a mover); four identical retailer orders recorded (one bank charge plus three PayPal Credit purchases added as manual rows), with lots for the item and its free gift set, and their eight 2025 sales linked (0 left on hand); one January 2025 PayPal Credit purchase added with its lot (its sale is still to be recorded).

- **2026-12-02** — Stage 1 (2025 expense categories), owner-approved, counts only: 5 personal rows → cost of goods (vinyl bought for resale; all units sold on Amazon in 2025); 2 Memberships rows → cost of goods (store purchases of items sold on eBay); 2 tax-software rows Taxes & Licenses → Legal & Professional; 1 settlement row → personal (owner: personal payment). An Amazon card charge covering a negative seller balance was confirmed as `settlement` (same rule as eBay; the owner re-tagged it). Re-queried totals reconciled per category.
- **2026-12-02** — Lots for the 5 re-tagged vinyl charges (one new item, 5 lots of 2 units, each charge funded to the cent from its order email) and the item's 10 Amazon 2025 sales linked oldest-first (0 units left, every sale `ok`). Cost of the linked units equals the charges.
- **2026-12-02** — Stage 1 (2026), owner-approved: 2 store charges for golf items bought for resale → cost of goods (one from Memberships, one from Personal); one live lot for a personal purchase soft-deleted with its now-empty item. Owner confirmed: a 2025 membership-kit lot stays cost of goods (resold); computer parts are business; a card in the bank feed is a personal card (payments to it stay `personal`).
- **2026-12-02** — Owner-directed lots: 12 identical 2025 retailer charges each funded one lot of 1 unit of an existing sealed-product item (owner identified the product; charge = lot cost to the cent). No sales of that item are recorded yet.
- **2026-12-02** — Stage 5 (2025 manual sales), owner-approved, counts only: **PayPal** — 24 sheet lines recorded as 14 single sales + 3 bundles (10 lines), each matched to a PayPal statement receipt (statements Jan 2025 – Sep 2026 all balance and chain); price = PayPal gross, fees = fees PayPal deducted (plus one instant-transfer fee taken on the withdrawal of that sale's money), shipping only where postage was paid from the PayPal balance (card-paid labels are already bank expenses). The year's PayPal bank deposits equal those sales' net plus the non-sale PayPal receipts to the cent. **Venmo / Cash App / Zelle** — 23 sheet lines with a matching bank deposit recorded as single sales; 4 Venmo cash-outs of those sales re-tagged `transfer` → `settlement` (platform `venmo`). Held for the owner: sheet lines with no deposit in the bank feed (Zelle before Sep 2025 likely landed in an unsynced checking account), possible personal-item sales, two amount mismatches, and the Venmo deposits that include them. A sheet line for a 1/1 card paid via the auction house is already recorded as that platform's sale (not duplicated). Every row `ai_reviewed`; totals re-queried per payment method and matched the plan.

- **2026-12-03** — Unlink-sale release: migration `20261203120000_unlink_sale_from_item.sql` applied before the app release (live function body verified identical to the repo; `authenticated` only). App released (`main` fast-forwarded, Vercel deploy succeeded). Sale panel → Inventory → "Wrong item? Unlink from inventory".

- **2026-12-03** — Duplicate items merged (owner-approved, 5 pairs, same product under two names: wording differences only, comparable unit costs, no shared charges, no owner-reviewed lots or sales). The duplicate's lots (19, incl. deleted ones) moved to the kept item and were marked `ai_reviewed`; the duplicates were soft-deleted. Per kept item, units, on-hand units and total lot cost were identical before and after. Candidates left for the owner: a value-box pair (with/without the sport in the name), a White Flare ETB pair (regular vs Pokémon Center wording at the same price), a headcover pair, two items named only as truncated email products.

- **2026-12-03** — Stage 5 (2025 manual sales) completed from the owner's 2025 sheet, owner-approved, counts only: 77 more sales recorded (cash, wire, Apple Cash, the held Venmo / Zelle / Cash App lines, and zero-cost household items the owner chose to report as business sales); one split payment (cash + Cash App) where that makes the wallet deposit tie; one Zelle sale recorded at the amount received rather than the sheet's price; 2 more Venmo cash-outs re-tagged `transfer` → `settlement`. Not added: a $0 row (owner: a card break, i.e. a breakdown for Stage 7, not a sale) and the sheet's TCGplayer payout summaries (the app's imported orders cover them and more). Re-run of the sheet-vs-app comparison: every 2025 eBay, Amazon, PayPal, wallet, cash, wire and auction-house line is in the app, apart from those two deliberate exclusions. Every row `ai_reviewed`; per-payment-method totals and payout rows matched the plan.

- **2026-12-03** — Owner correction: two 2025 sheet lines for one Charizard X UPC (half cash, half Zelle) merged into one sale with a split payment (cash + Zelle); the duplicate sale soft-deleted with its payout row. 2025 manual sales 126 → 125; total unchanged.

- **2026-12-03** — Owner correction: a 2025 single sale that was really one order of two items converted to a bundle (old sale soft-deleted with its payout row; bundle with two lines priced by that week's sale prices, each linked oldest-lot-first; one bundle payout row). Total and payment rail unchanged; the wallet deposit still ties.

- **2026-12-03** — Owner-directed: two items with the same name (one sealed ETB product) merged; the duplicate's 1 lot and 1 sale moved to the kept item, duplicate soft-deleted. Lots, units, on-hand units and lot cost identical before and after. Also restored one lot the owner deleted by mistake (its charge funding and sale link were intact).

- **2026-12-03** — Rename release: migration `20261203130000_custom_names.sql` (two additive nullable columns, `sales.custom_name` and `transactions.custom_merchant`) applied before the app release; verified present, no existing rows changed. App released (`main` fast-forwarded). Edit Sale → Name; Expenses → Rename (bank rows included).

- **2026-12-03** — Owner-directed: items the owner had renamed to identical names merged (2 pairs; no shared charges, no owner-reviewed rows). Duplicates' lots (incl. deleted ones) and sales moved to the kept item; duplicates soft-deleted. Per kept item, lots, units, on-hand units, lot cost and sale count identical before and after.

- **2026-12-03** — Owner-directed: one more pair of items for the same sealed product (names differing by one letter) merged; same checks and before/after totals identical.

- **2026-12-24** — An accidentally deleted bank deposit (Zelle proceeds of an in-person sale) re-created by hand from the bank app as a manual `settlement` row with the account's id and a note (the bank sync does not resend deleted rows). Three stale net-zero pair marks cleared on charges whose refund partners the bank sync had removed (the bank dropped those refunds). App change on the branch: deleting a transaction is delayed 10 seconds with Undo (the row is only hidden until then).
- **2026-12-24** — Lots added for 18 posted cost-of-goods charges from 2026-12 that were matched to order emails. That's 16 new lots and 4 new items, plus 2 hand-entered lots that had no charge linked to their charge (no duplicates created). One foreign-currency order was confirmed against the Fed H.10 rate, and its foreign transaction fee was folded into the same lots. One existing lot's quantity was corrected to match its order email (same total cost). Three pending charges were left for the next run.

- **2026-12-24** — Owner-directed (sealed product, two sizes, seven same-day charges): two lots of the smaller size that had been filed under the larger size moved to the right item; five unfunded lots linked to the three charges that funded nothing (each charge covered to the cent by its lots' unit costs). Result matches the owner's counts; every charge fully funded, lot cost = charges.

## Next

See [books-next-steps.md](books-next-steps.md) (the working checklist) and TASKS.md "Books cleanup": Phase 2 (classify wallet deposits), Phase 3 (missing sales), Phase 4 (missing expenses), Phase 5 (year-end inventory values), Phase 6 (close each year and hand to the preparer).
