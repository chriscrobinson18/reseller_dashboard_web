# Inventory (`src/pages/InventoryPage.tsx`)

Item + lot management. The only page that uses the centralized `useItems()` hook from `src/lib/queries.ts` instead of a page-local fetch function.

## Data

- `useItems()` → `fetchItemsWithLots()`: fetches `items` joined with `inventory_lots(...)`, filters `deleted_at is null` on items, then client-side filters out soft-deleted lots per item (`.filter(l => !l.deleted_at)` — the join itself can't apply that filter). Ordered by item `name`.
- `itemUnitsInStock(item)` and `itemAvgCost(item)` (also in `queries.ts`) are the shared helpers for "units remaining" and "weighted-average unit cost" — reused by the page's `getItemSummary`-style totals. Note `itemAvgCost` weights by `quantity_purchased`, not `quantity_remaining` — it's "what did this item cost on average across all purchases ever," not "average cost of what's left."

## Views

A two-way segmented control next to the search box switches between two views over the same `useItems()` data (`view: 'item' | 'date'`, local state — not persisted or in the URL). The search box filters items by name/category in both. Box breakdowns have their own dedicated page at `/breakdowns` (see [`docs/features/breakdowns.md`](breakdowns.md)).

- **By Item** (default) — the expandable item/lot tree described below.
- **By Date** — `LotLedger`, a flat newest-first ledger of *every* lot across all items, one row per lot with no grouping or subtotal rows. Sorted by effective lot date (`purchase_date ?? created_at`), tie-broken on `created_at`. This is the shape to use when reconciling purchases against bank transactions chronologically; the Purchase Tx cell, trade pill, and edit/delete actions behave identically to the item view.

The footer count reflects the active view — items in By Item, lots in By Date.

## List view (By Item)

- **Sorting (2026-12-03): By Item: Item, Category, In Stock, Value at Cost, Avg Cost, Lots (default A→Z). By Date: Date, Item, Purchased, Remaining, Unit Cost, Lot Cost, Purchase Tx (default newest first). every column header sorts (click again to reverse) via the shared `SortableTh` (`src/components/SortableTh.tsx`) and `sortRows` / `useSort` (`src/lib/sortRows.ts`): stable, number-aware text ("Box 2" before "Box 10"), empty values last; text columns start A→Z, numbers and dates high→low. Phones get a Sort dropdown instead of headers. The default order is unchanged.**


- Expandable rows (`expandedIds: Set<string>`, click anywhere on the item row to toggle) revealing a sub-table of that item's lots.
- Header totals: item count, total units in stock (sum across ALL items' lots, not just filtered/visible ones), total value at cost.
- Per-item row: name, category (free-text product category — NOT a Schedule C category), units in stock, value at cost, avg cost, lot count, expand chevron. "Sold out" label when `unitsInStock === 0`.
- Per-lot sub-row: purchase date (`purchase_date`, falling back to `created_at` for lots entered before the column was added), purchased/remaining quantities, unit cost, value (`remaining * unit_cost`), purchase-transaction link status (`Linked` vs. italic `No purchase record` — clickable, see below), and a "% sold" progress bar (`(purchased - remaining) / purchased * 100`).
- "Add purchase lot" row always rendered at the bottom of an expanded item's lot list, even when the item has zero lots.

## Review markers (added 2026-11-13)

Lot rows (By Item, ledger, mobile) show a compact review badge. The Edit Lot modal has the Review section ("Mark reviewed by me" / "Unlock to edit"). An owner-reviewed lot's item, quantity purchased, cost, date and funding links are locked against AI and imports. `quantity_remaining` still moves with sales. See `docs/supabase-schema.md` → Review markers.

## Mutations

- `createItem`/`updateItem`/`deleteItem` (soft delete) — straightforward, via modals `AddItemModal`/`EditItemModal`.
- `createLotsForPurchase`/`updateLot`/`deleteLot` (soft delete) via `AddLotModal`/`EditLotModal`. `createLotsForPurchase` accepts an optional `transactionId` to link the new lot directly to a COGS purchase transaction at creation time — the alternative path (linking an *existing* lot after the fact) is `linkLotToTransaction`/`unlinkLotFromTransaction`, exposed via `TransactionInventorySection` on the Expenses page and via the Purchase Tx cell here.
- There is deliberately **no** single-lot `createLot` primitive. Every creation path goes through `createLotsForPurchase` so the penny-splitting below can't be bypassed (the trade flow inserts its own rows directly, since FMV allocation is its own calculation).
- Edit/delete actions on item and lot rows only appear on hover (`opacity-0 group-hover:opacity-100`) — no keyboard/touch-friendly affordance currently.

## Recording a trade

A **"Record Trade"** button next to "Add Item" in the page header opens `RecordTradeModal` (`src/components/modals/RecordTradeModal.tsx`). See [data-flows.md](../data-flows.md#recording-a-trade-recordtrade-in-mutationsts) for the full mutation sequence.

### `RecordTradeModal` UX

Single-step modal (wider than a standard modal). Fields:

- **Header:** trade date (defaults today), counterparty (free text, optional), FMV source notes (optional but nudged — placeholder `"e.g. 'eBay sold comps saved'"` with inline hint "Recommended for IRS defensibility"), notes (optional).
- **"You gave" section:** repeating rows of `ItemPicker` (restricted to items with `quantity_remaining > 0`) + quantity + FMV per unit + read-only line total. "+ Add line" button. Subtotal shown.
- **"You received" section:** repeating rows of `ItemPicker` with an inline "+ Create new item" affordance that expands an inline name input (no separate modal). Quantity + FMV per unit (becomes `unit_cost` on the new lot) + read-only line total. "+ Add line" button. Subtotal shown.
- **"Cash boot" section** (collapsed by default): toggle "Cash changed hands?" expands a direction segmented control ("I paid" / "I received") + amount field.
- **Footer — live balance:** `Given $X + Paid $Y = Received $Z + Received cash $W`. Green check when balanced (within $0.01); red warning with specific delta otherwise. "Record trade" submit button is disabled until balanced and both sides have at least one line.

A small **info** button at the top-right of the modal opens an in-place help popover covering: the FMV-anchored barter rule, the balance equation (given + cash paid = received + cash received), the Schedule C wash for the two non-cash legs, FMV-source-note defensibility, and the delete-and-re-record edit path.

### Trade-acquired lot marker

Lots with `trade_id != null` display a small purple **"Trade"** pill in the lot sub-row (same visual treatment as status badges). Clicking the pill opens `TradeDetailSlideOver` (`src/components/TradeDetailSlideOver.tsx`).

### `TradeDetailSlideOver`

Read-only slide-over (drawer pattern). Shows trade date, counterparty, FMV source notes, notes; given-side and received-side line items with links to the sale/item; cash boot amount and link to the bank transaction if present; all linked transactions (income, COGS, cash boot). **Delete trade** button → `ConfirmDialog` with lifecycle and FIFO-reversal warnings; disabled if any received lot has been depleted.

## Purchase Tx cell → `LotTransactionSlideOver`

The "Purchase Tx" cell in each lot sub-row is a button opening `LotTransactionSlideOver` (`src/components/LotTransactionSlideOver.tsx`), which handles both states.

**Linked** — a **Funding** panel listing every `inventory_lot_transactions` row for the lot: merchant, date, `CategoryBadge`, source, that transaction's own total, and the amount it contributed. Each row's amount is click-to-edit (`updateLotTransactionAmount`) and carries its own remove ✕ (`unlinkLotFromTransaction(lotId, transactionId)`). The footer reads **Funded of $X**, green once the links sum to the lot's cost:

- within $0.01 → green, no warning
- under → amber "$X of this lot isn't funded yet — add the other payment method"
- over → amber "funding exceeds the lot cost by $X"

A lot can have **several funding sources**. The motivating case is a split-tender purchase: an eBay order paid $80.00 on a card (which Plaid syncs) and $25.00 from marketplace balance (which never touches a bank and must be entered by hand). **Add funding source** reopens the picker to attach the next one, defaulting its amount to whatever of the lot is still unfunded, capped at that transaction's own total. Already-linked transactions are filtered out of the candidate list.

This replaced an earlier cross-lot "Purchase allocation" panel that compared the sum of a transaction's lots against the transaction amount. That question — *has all of this purchase become inventory?* — now lives where it belongs, on the Expenses side in `TransactionInventorySection`, which sums `allocated_amount` per transaction. The lot panel answers the complementary question, *is this lot fully paid for?*, and neither double-counts a split lot.

The full **Unlink transaction** button at the bottom only applies when there's exactly one source; with several, remove them individually.

A blue notice appears when the lot's effective date disagrees with the transaction's, with a **Use tx date** action (`setLotPurchaseDate`). This is the cleanup path for lots linked before date-syncing existed — `AddLotModal` defaults new lots to *today*, so a lot entered now for an older purchase carries a date that misorders FIFO. Comparison is on the date part only, since `created_at` is a timestamp while `transactions.date` is `yyyy-MM-dd`.

**Unlinked** — a searchable picker over `useLotLinkCandidates()`: money-out transactions that are either **uncategorized or already Cost of Goods**, newest first, capped at 500. Rows already categorized as something else are treated as settled and hidden, as are transactions already funding this lot. Each row shows its current category (or an italic `Uncategorized`). Candidates whose absolute amount equals the lot total within $0.01 get a green "match" pill and are **sorted to the top**; everything else keeps the query's date-desc order (the sort is stable). Both the pill and the sort read the same `isAmountMatch` helper so they can't drift apart.

Search runs through the shared `matchesSearch`/`parseSearchTerms` helpers in [`src/lib/transactionSearch.ts`](../../src/lib/transactionSearch.ts) — the same ones the Expenses page uses — so **amounts, dates, and categories are searchable here too**, not just merchant. Typing `84.23` finds the card leg of a split purchase directly.

Linking **closes the panel**, same as it did before multi-source funding existed. Adding a second source is the uncommon case and stays one deliberate reopen away, rather than making every ordinary link end on a panel you have to dismiss.

Linking offers two default-on checkboxes, both applied by `linkLotToPurchase()`: **categorize as Cost of Goods** (see below) and **set the lot's purchase date to the transaction's**. Both are shown only for the *first* link — a second funding source shouldn't silently re-date a lot that's already anchored. Linking does *not* touch `purchase_date` unless that second box is ticked — the lot and transaction dates are genuinely different events (order placed vs. charge posted), so the overwrite is offered rather than forced.

### Why the picker isn't COGS-only

This flow exists to reconcile **backwards** — the user knows they bought inventory and goes hunting for the bank transaction, which in a messy ledger is usually still uncategorized. A COGS-only picker would be empty in exactly the case the feature is for. So the picker includes uncategorized rows, and linking offers a default-on **"Also categorize it as Cost of Goods"** checkbox; `linkLotToPurchase()` in `mutations.ts` performs the link and the recategorization together. Unticking links without touching the category, which leaves a lot pointing at a non-COGS transaction — valid mid-cleanup, but it will under-report Part III until fixed.

Both paths invalidate `['items']`, `['lots-for-tx']`, `['transactions']`, and `['lot-link-candidates']` so this page, the Expenses page, and `TransactionInventorySection` stay in sync.

`useTransaction(id)` (in `queries.ts`) fetches the linked transaction directly by id rather than reusing the Expenses page's fetch — that one is period-scoped (YTD by default), so a lot linked to an older purchase would otherwise not be found. `useLotLinkCandidates()` is unscoped for the same reason.

## Lot cost entry and penny splitting

`AddLotModal` takes cost as either **total paid** (default) or **cost per unit**, toggled by a segmented control; either way it resolves to a lot total. `TransactionInventorySection` on the Expenses page is total-only, and offers a "Use $X" shortcut that fills in the transaction's still-unallocated remainder.

`unit_cost` is 2dp per-unit money, so a total that doesn't divide evenly can't be represented by one lot: 3 for $10.00 at $3.33/unit is a $9.99 lot, which under-reports COGS by a cent and stops the purchase reconciling against the $10.00 transaction. `splitLotCost()` (`src/lib/lotCost.ts`) instead pushes the remainder cents onto the trailing units and returns **cost tiers**:

```
splitLotCost(10, 3) → [ { quantity: 2, unitCost: 3.33 },
                        { quantity: 1, unitCost: 3.34 } ]   // = $10.00 exactly
```

**Each tier becomes its own `inventory_lots` row** — one row carries a single `unit_cost`, so an uneven purchase legitimately produces two lot rows sharing an item, purchase date, and `transaction_id`. Both modals preview this before submit so the extra row isn't a surprise. The cheaper tier is ordered first, so FIFO consumes base-priced units before rounded-up ones.

`splitLotCost` is covered by `src/lib/__tests__/lotCost.test.ts`, including a sweep asserting the tiers always sum back to the requested total across quantities 1–25.

## Capitalized cost adjustments (grading, shipping to grader)

A lot's cost doesn't stop at the purchase. Buy a raw card for $10, pay PSA $20 to grade it and $5 to ship it there, and that card's real cost is $35. `lot_cost_adjustments` records those later costs and folds them into the lot's basis.

**Why capitalize instead of expensing.** Both fees are direct costs of preparing one identifiable item for sale, which makes them inventory cost rather than an expense (ASC 330-10-30-1; the IRC §263A costing principle). The rule of thumb is freight-**in** vs freight-**out**: shipping a card *to the grader* capitalizes, shipping a sold item *to a buyer* stays `shipping_postage`. Beyond correctness, expensing severs the fee from the card, so per-item profit reports a margin that card never earned — capitalizing is what makes the profitability number true.

**No double deduction.** Schedule C totals read from `transactions`; per-sale profit reads from `inventory_movements` → `inventory_lots.unit_cost`. The `cost_of_goods` transaction is the deduction, the basis increase is a reporting figure, and the two tracks never meet. See [`docs/superpowers/specs/2026-06-23-box-opening-and-grading-design.md`](../superpowers/specs/2026-06-23-box-opening-and-grading-design.md) for the CPA-reviewed rationale.

### The deduction toggle

`AddLotCostAdjustmentModal` (opened by the receipt icon on any lot row) makes you choose where the deduction comes from — the fee is deductible exactly **once**:

- **Create a transaction** — posts a `cost_of_goods` row dated `incurred_on`. For cash/manual payments, or anything that hasn't synced.
- **Link an existing one** — points at a transaction already in the books, typically the Plaid-synced charge from the grader. Posts nothing. Candidates come from `useLotLinkCandidates()`, the same unscoped negative/uncategorized-or-COGS query the purchase-linking flow uses.

Without this choice, recording a grading fee paid by a synced card would deduct it twice. Which path was taken is stored on `created_transaction`, and it governs deletion: removing an adjustment deletes a transaction it *created* (that row was wrong too) but never one it merely *linked* (a real bank record that exists independently).

### The basis invariant

`unit_cost` is always the **all-in current basis** per unit, and is recomputed from scratch on every add and remove:

```
unit_cost = (initial_unit_cost × quantity_purchased + Σ active adjustments) / quantity_purchased
```

`inventory_lots.initial_unit_cost` stores the pre-adjustment basis so this is computable without inferring history (backfilled to `unit_cost` for existing lots). Recomputing rather than incrementing is deliberate: `basisFromAdjustments()` in [`src/lib/lotCost.ts`](../../src/lib/lotCost.ts) works in integer cents and rebuilds the figure each time, so a lot adjusted and un-adjusted repeatedly always lands back on exactly its original basis. An incremental version accumulates a rounding error every trip.

**Rounding.** For `quantity_purchased = 1` — grading a single identified card, the case this exists for — the math is exact. For multi-unit lots, 2dp per-unit money can't always express the true share, so `unitCost × qty` can sit up to `qty − 1` cents below the real total. `basisFromAdjustments` returns `totalBasis` separately for that reason, and the UI shows the total, which is the honest number.

### Display

A lot with adjustments gets a disclosure arrow on its Unit Cost cell, in both the item-grouped and date-ledger views. Expanding shows what the basis is made of:

```
Basis: $35.00
  $10.00  Purchase · 2026-03-12
  $20.00  Grading · 2026-04-08 · PSA · PSA 10
   $5.00  Shipping to grader · 2026-04-06   [linked txn]
```

Each adjustment row can be removed individually; deleting the lot cascades a soft-delete to its adjustments but **keeps** their transactions — the fee was really paid, so the deduction stands (same reasoning as `deleteSale`).

## Purchase credits

*Added 2026-12-01; returned items and purchase search 2026-12-02.* One flow handles every refund on inventory you bought: **items sent back** (a return, with or without a restocking fee) and **goods kept** (price match, rebate, partial refund for a damaged item). Tax-wise a return removes the goods and a kept-goods refund is a purchase allowance that lowers their cost (Treas. Reg. §1.471-3(b): inventory cost is the invoice price less trade or other discounts). Either way the refund stays a `cost_of_goods` transaction, so **Schedule C is unchanged**: purchases are net of it in the year it arrived.

**How to use it:** open the refund in Expenses (a positive `cost_of_goods` row). **Refund applied to purchase** (`PurchaseCreditSection`) → **Apply to a purchase**:
1. **Find the purchase.** Cost of Goods charges with lots from the year before the refund, same merchant first. Type to filter by merchant and/or amount (`walmart 129`, `$129.99`, `lego`).
2. **Units sent back** per lot (0 = kept). Only unsold units can be returned.
3. **Refund amount** (defaults to what's left of the refund; one refund can be split across several purchases).
4. A **preview** shows each lot after the refund (units, cost per unit, "lot closes"), any restocking fee, and warns when a price adjustment reaches units already sold. **Apply refund** writes it; the × on an applied lot undoes it (returned units go back in, cost restored).

**The money math** (`splitPurchaseCredit`, `src/lib/lotCost.ts`, unit-tested):
- **No units returned:** a price adjustment split across the purchase's lots by what the charge paid for each (`distributeCredit`), in whole cents, moving cents so each lot lands on an exact per-unit price where possible.
- **Units returned, refund ≤ their cost:** the refund covers the returned units at cost. Any shortfall is a **return fee** (restocking fee): it stays an expense inside cost of goods and is **not carried in inventory**, so the kept units keep their price. Example: 3 × $100, 1 returned for $90 → 2 × $100 kept, $10 fee.
- **Units returned, refund > their cost** (tax or shipping refunded too): the returned units come off at cost and the excess is a price adjustment on the units kept. If nothing was kept, it's refused.

**What it stores:** one `inventory_lot_transactions` row per affected lot, pointing at the refund. `allocated_amount` (magnitude) is the refund applied to that lot; the sign comes from the transaction (charges `amount < 0` fund the lot, refunds `amount > 0` reduce it). `returned_quantity` and `return_fee` (migration `20261202120000_lot_link_returns.sql`) record the return so it can be shown and undone. A partial return lowers the lot's `quantity_purchased` and `quantity_remaining`; returning **every** unit closes the lot (soft delete), because a lot must hold at least one unit. Closed-by-return lots still show on the purchase and the refund (`fetchLotsForTransaction` → `returned_all`), so both keep adding up. Undo reopens it.

**Cost per unit** is recomputed from the links (never by subtracting a delta, so apply/undo round-trips exactly): `initial_unit_cost = (Σ charges − Σ (credits + return fees)) / quantity_purchased` (`unitCostAfterCredits`), then `recomputeLotBasis` folds grading adjustments back in for `unit_cost`. A single multi-unit lot whose net doesn't divide evenly rounds its unit price by under a cent (same tolerance as `basisFromAdjustments`).

**Guards** (`planPurchaseCredit`): the refund must be posted (not pending), Cost of Goods, not in a net-zero pair and not a trade row; the purchase must be a Cost of Goods charge on or before the refund date, with lots; the amount can't exceed what's left of the refund; returned units can't exceed the unsold units; every lot must be fully funded by its links (a part-funded split-tender lot is refused: fix its funding first). Lots from a breakdown are refused: adjust the cards in the breakdown instead.

**Effects:**
- **Sale profit:** sales read the lot's `unit_cost`, so a price adjustment updates every sale from those lots (including ones already sold). A return doesn't change the per-unit cost.
- **Ending inventory:** returned units are gone from `quantity_remaining`, and kept units carry the net cost, so Part III's lot-based estimate matches.
- **Reconciliation:** the charge stays fully allocated (gross) and its lot rows show "N returned", "refund −$X", "fee $X". The refund shows "Applied $X of $Y". `LotTransactionSlideOver` nets refunds and fees out of "Funded" and shows them as non-editable rows; × undoes.
- **Worklist:** Expenses → Inventory filter → **"Refunds not applied to a purchase"** lists Cost of Goods refunds (not net-zero paired, not trades) with less applied than the refund.

**Caveats:** if the refund transaction is ever deleted (a Plaid pending→posted swap replaces the row), its links cascade away: the lot keeps the lowered cost or quantity with nothing recording why, and `LotTransactionSlideOver` shows the lot as over-funded. Re-apply from the posted refund (for a return, add the units back with Edit lot first). Writes are sequential client calls, not one database transaction, like the rest of the lot mutations.

## Opening a box (UI: "Breakdown Inventory")

A **"Breakdown Inventory"** button next to "Record Trade" in the page header opens `OpenBoxModal` (`src/components/modals/OpenBoxModal.tsx` — component/file/mutation names kept as-is; only the user-facing label changed). One item **already sitting in inventory** splits into a lot per resulting card — parting out a sealed box or a bundle of singles works the same way.

**The box isn't named or costed by hand — it's picked.** A sealed box is bought and entered into inventory the same way as any other item (Add Item + Add Lot, purchase transaction linked and categorized `cost_of_goods`), so its cost is **already deducted** on Schedule C by the time it's opened. `OpenBoxModal` starts with an `ItemPicker` (restricted to items with stock) and, once an item is chosen, a list of that item's lots to pick from — purchase date, unit cost, quantity in stock. Selecting a lot fixes the box's cost (`unit_cost × quantity to open`, read-only) and how many units are being opened. **Opening a box therefore posts no new transaction** — doing so would double-deduct a cost that's already on the books. See [`docs/superpowers/specs/2026-06-23-box-opening-and-grading-design.md`](../superpowers/specs/2026-06-23-box-opening-and-grading-design.md) for the full history (the original design assumed the box hadn't been recorded yet and posted a fresh transaction at open time — revised same-day, before wider use, once it was clear most boxes are bought and entered normally first).

### Allocation methods

`allocateBoxCost()` (`src/lib/boxAllocation.ts`) splits the box cost three ways, live-previewed as the user types:

- **Relative value** (default) — enter each card's estimated FMV as a weight; basis = `box_cost × (card_weight / Σ weights)`. This is the relative-sales-value method (Treas. Reg. §1.471-2(c); ASC 330-10-30) — the standard approach for card/coin/comic dealers splitting one cost across joint products of unequal value. Falls back to an equal split if every weight is left at 0, with a warning shown in the modal.
- **Equal split** — every card gets `box_cost / card_count`, no per-card input.
- **Specific $** — the user types each card's dollar basis directly; must sum to the box cost within a cent or the modal blocks submit.

Like `splitLotCost`, the math works in integer cents so the split always sums to the box cost exactly. For `relative_fmv` (and its equal-split fallback) it uses the **largest-remainder method** — floor each card's exact share, then hand the leftover cents one at a time to the cards with the biggest fractional remainder — rather than dumping every remainder cent on the trailing card. Pushing them all onto one card is fine for `splitLotCost`'s even per-unit splits, but here cards can have very different weights, so a trailing-only rule would visibly overcharge whichever card happened to be entered last.

### Lazy Breakdown

An alternative to the all-at-once flow for box opens where pull counts aren't known upfront.

**Entry point:** "Breakdown Inventory" → "Start — Add As I Pull" — picks the source lot and date only; no cards required upfront.

**Flow:**
1. "Start — Add As I Pull" creates an *open* breakdown (`status = 'open'`) and depletes the source lot (`quantity_remaining − 1`).
2. `BoxOpeningDetailSlideOver` shows an "In Progress" badge and pool balance: `remaining = box_cost − Σ(child lot unit_costs)`.
3. "Add Pull" adds one card lot at a time. Each pull specifies an item and a basis amount drawn from the pool.
4. "Close Box" finalizes: if any pool balance remains, inserts a `transactions` row (`cost_of_goods`, negative amount) as a bulk write-off, then marks the breakdown `'closed'`.

**Accounting:** this was designed for §471(c) NIMS (cost hits COGS when a card sells; the close-out write-off as a bulk disposal). **The owner chose traditional §471 on 2026-11-09**, where Line 4 = beginning + purchases − ending: the box was already counted as a purchase when bought, so the close-out's extra `cost_of_goods` row would **deduct the same cost twice**. Under the traditional method discarded cards should simply leave ending inventory (no new transaction). No close-out write-off rows exist as of 2026-11-13; fixing `closeBoxOpening` is open in TASKS.md. The pool balance display shows how much basis is unallocated at any point.

**Schema note:** `box_openings.status` added in migration `20260928120000_lazy_box_breakdown.sql`. All pre-existing breakdowns are `'closed'`; all-at-once `openBox()` also sets `'closed'` explicitly.

### `OpenBoxModal` UX

Single scrollable form (matches `RecordTradeModal`'s pattern, not a stepper):

- **Item to break down:** `ItemPicker` (items with stock only, no "create new" — the item has to already exist to be broken down) → a list of that item's lots (date, unit cost, remaining) → once picked, a compact summary card with a "Change" link back. If the item has exactly one open lot, it's auto-selected.
- **Quantity to break down** (capped at the lot's remaining, default 1), **broken-down-on date** (defaults today), and the resulting **cost** (read-only, derived from the lot).
- **Notes**, allocation method segmented control.
- **Cards:** repeating rows — `ItemPicker` with inline "create new item" (same pattern as `RecordTradeModal`'s received side: click create, type a name inline, no separate modal) plus a mode-dependent input (est. value / cost $ / nothing for equal) and a read-only computed-basis column that updates live. "+ Add card" button; each row has a remove button (disabled below 1 row).
- **Footer:** running allocated total, submit disabled until a box lot is picked, every card has an item, and (for `specific_id`) the entries sum to the box cost.

### Incomplete-breakdown ⚠️ banner

When the Apple Shortcuts quick-entry creates a breakdown (`shortcut_record_breakdown`), it inserts a `box_openings` row with `source_lot_id = null` — the source item isn't known yet. The Inventory page detects these via `useIncompleteBreakdowns()` (queries `box_openings` where `source_lot_id IS NULL AND deleted_at IS NULL`) and renders a collapsible ⚠️ banner between the action buttons and the inventory table:

```
⚠️  1 breakdown needs completion — source item not linked
[collapse ▲]
  • Topps Blaster Box — 1 unit — Aug 23     [delete]
```

**Delete** on a banner row permanently removes the incomplete `box_openings` row (no lots to cascade to — none were created). The banner does not support completing the breakdown in place; that requires opening "Breakdown Inventory" from the normal flow and picking the item + lot.

### `openBox` mutation (`src/lib/mutations.ts`)

Not wrapped in a server-side transaction (v1, matching the spec) — reads the source lot's `unit_cost` and depletes `quantity_remaining` by the requested quantity (same shape as a sale, just a direct update rather than going through `record_sale`), inserts the `box_openings` audit row (`source_lot_id`, `quantity`, `transaction_id` mirroring the source lot's — may be `null`), then loops the cards: find-or-create the item, insert a `quantity_purchased = 1` lot (`unit_cost` = that card's computed basis, `box_opening_id` set, `transaction_id` shared with every other card from the same box), and mirror the funding link into `inventory_lot_transactions` **only if the source lot had one** (nothing to link to otherwise). A partial failure mid-loop leaves a partial opening; delete it and retry.

Because the resulting lots are structurally ordinary lots — just with `box_opening_id` populated — FIFO depletion, `record_sale`, and returns need no changes to handle them.

### Breakdown pill and detail view

Lots with `box_opening_id != null` show a small teal **"Breakdown"** pill in the lot sub-row (same treatment as the purple Trade pill), in both the item-grouped and date-ledger views. Clicking it opens `BoxOpeningDetailSlideOver` (`src/components/BoxOpeningDetailSlideOver.tsx`, titled "Breakdown"): name/date/method, cost with the source lot it came from (and how many units remain there), every resulting card with its allocated basis (and a "sold" marker once depleted), the source lot's original purchase transaction shown as **already deducted — no new Schedule C entry**, and notes.

**Delete breakdown** — blocked if any resulting card has already been sold (`quantity_remaining < quantity_purchased`), same guard as deleting a trade; delete those sales first. Otherwise soft-deletes the card lots (cascading a soft-delete to their own `lot_cost_adjustments`, same as `deleteLot`), **restores the broken-down quantity back onto the source lot**, and soft-deletes the `box_openings` row. No transaction to reverse — breaking down never created one.

## Purchase date

`inventory_lots` has a `purchase_date date` column (nullable). All new lots get a `purchase_date` set from the date picker (defaults to today). Lots created before the column was added show their `created_at` date as a fallback. The `purchase_date` is editable via the Edit Lot modal and is what the page's "Purchase Date" column displays.

## Lot data rules (books cleanup)

Rules the owner set on 2026-11-12 for building lots from historical data and linking sales to them. Use them for any future bulk entry. The step-by-step procedure is the `/add-cogs-lots` skill (`.claude/skills/add-cogs-lots/SKILL.md`). Keep the two in sync.

**Lots from cost-of-goods charges**
- Match each unlinked `cost_of_goods` charge to its order email by **merchant + exact amount**; re-check every match for the same merchant.
- Create lots only when each item's subtotal can be read or derived from the email (a foreign-currency order counts: its prices still give the ratio). Otherwise skip; the charge stays visible under Expenses → **"Cost of goods without lots"** (e.g. emails that list items without prices, several candidate orders, totals that don't match).
- One lot per distinct item. Lot costs sum **exactly** to the charge: split across items by price ratio (tax, shipping and FX included proportionally), then penny-split per unit as `splitLotCost` does.
- A single-shipment partial charge that is clearly one item's subtotal may be used. For multi-order drops, only delivered orders get lots; cancelled orders are handled as charge/refund net-zero pairs.
- **Net-zero pairs are skipped** (owner, 2026-11-20): a charge that is already paired, or has an exact same-merchant refund within 90 days (even a pending one), gets no lots and no pairing from the `/add-cogs-lots` run. It is listed for the owner; pairing is done separately in Expenses → Net-zero pairs.
- All units stay on hand until a sale is linked. Lots created from the Expenses panel take the charge's date as `purchase_date`.
- Memberships and subscriptions are never inventory (category "Memberships", Line 27a).

**Charge/refund pairs.** Same merchant + same amount + refund within 90 days → net-zero pair. Pairs reaching into a prior year are left out (that refund correctly reduces the later year's cost of goods). Partial refunds stay as separate refunds.

**Linking sales to lots**
- Only when the sale title and the item clearly refer to the same product (model/set number, or near-identical wording, or a confident same-product judgment), only one item plausibly matches, and the sale is a sealed/whole product (singles, packs and slabs need a breakdown first).
- Units are taken oldest-first via `inventory_movements`, as `record_sale` / `link_sale_to_item` do; a lot bought after the sale is allowed only within a 60-day presale window.
- **Returns and inventory (2026-11-23):**

  | Scenario | Link the sale? |
  |---|---|
  | Shipped, then returned (item back on the shelf) | No, if the import already marked it a full return: the unit never left in the books, which matches reality. If it was linked, use **Edit Return** with the same refund to restore the units |
  | Refunded before shipping (cancelled) | No: the unit never left |
  | Refunded but the buyer kept it (or it was lost in transit) | **Yes**: the unit is gone, so its cost is cost of goods sold |
  | Partial return | Link the sale, then record the return for the units that came back |

  Titles whose quantity disagrees with the sale's quantity are skipped. The Dashboard's "not linked" warning and the Sales tab's link prompt both leave full returns out.
- Verify after each round: units and costs match the plan, no lot below 0 or above its purchased quantity, every movement on the sale's own item.

**Duplicate items.** Merge two items only when they are the same product (wording differences only, comparable unit cost) **and their lots come from distinct charges** (no charge shared or over-allocated). Different formats or variants stay separate. The duplicate is soft-deleted after its lots and sales move.

## Gaps vs. mobile (TASKS.md backlog)

No "low stock" threshold/alert. No personal-use-withdrawal/shrinkage adjustment type (needed for Schedule C Line 36 to correctly exclude those from COGS).
