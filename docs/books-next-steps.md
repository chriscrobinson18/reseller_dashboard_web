# Books: next steps (as of 2026-12-02)

The working checklist for getting 2025 and 2026 up to date. Context and rules: [books-cleanup-handoff.md](books-cleanup-handoff.md). Public repo: no amounts, merchant names, order numbers or personal names here; the owner's private notes and the 2025 cost & sales sheet hold the specifics.

## Order of work (owner's plan)

Finish each stage for **both years** before the next, because each depends on the one before: charge → inventory lot → sale → bundle → breakdown.

1. **Expense categories** — review every bank/card expense's category. *2026 cost of goods: done. 2025: first pass done 2026-12-02 (evidence-backed fixes applied; uncategorized rows and the Cash App self-transfer left for the owner). 2026 non-cost-of-goods: next, reviewed on its own.* Don't mark cost-of-goods rows "Reviewed by me" until their lots are done (the review lock blocks AI linking).
2. **Expenses outside the bank feed** — wallet-balance and cash purchases (Facebook Marketplace / Groups, Discord), PayPal Credit purchases, store credit, cash at the storage facility. Manual `cost_of_goods` rows per [reconciliation.md](reconciliation.md#manual-entries-for-money-outside-the-bank-feed).
3. **Inventory lots for every cost-of-goods charge** — Expenses → Inventory filter: "Cost of goods without lots" (2025 has the backlog), "Refunds not applied to a purchase". The 2025 sheet covers many purchases with no order email. Create the 2024 carry-over lots from the sheet's 2024 rows.
4. **Marketplace sales (eBay / Amazon / TCGplayer)** — tie-out clean, then link unlinked sales to lots (the sheet's eBay/Amazon rows give the item per order number).
5. **Manual sales** — PayPal, Venmo, Cash App, Zelle, Apple Cash, cash, wire; platforms Facebook Marketplace / Groups / Discord. The 2025 sheet lists the 2025 in-person sales with payment method; match each to a wallet deposit. Multi-item deals are bundles. *2025: done 2026-12-03 — every sale on the owner's 2025 sheet is in the app (PayPal from statements; wallets, cash, wire and Apple Cash from the sheet). Not started: all of 2026 (15 PayPal receipts without a recorded sale, list in the session).*
6. **Physical count** on one date (count sheet from the app).
7. **Breakdowns** — work backwards: sealed lots gone with no sale + single-card sales with no lot. The sheet's "Card Break" rows are a 2025 breakdown log.
8. **Residual** — cash sales nobody recorded, kept, given away or lost; documented pricing method.
9. **Close** — 2025 and 2026 ending inventory, Schedule C per line, preparer package.

## Open items carried over (owner action unless noted)

- [ ] **Graded card sold through the grading company (Oct 2025):** fix the sale date to the real sale date (it was recorded with today's date), delete the standalone "grading order fees" lot, attribute the post-grade charge to the sale. Later: breakdown of the source collection into the card and link the sale.
- [ ] **Storage units A and B:** lots are funded and costed; owner does the breakdowns (date = cleanout day), then link the 2025 sales of those items. Confirm how the mover was paid.
- [ ] **Booster boxes sold 2026 (2 units):** one is the 2025 launch win (add its win fee to the lot), the other a late-2023 purchase that was never in inventory. Decide $0 basis (if the 2023 return deducted it) or cost basis; then add the lot and link the sale. Also add the other win fee to its pair's lot.
- [ ] **Small 2026 PayPal debits recorded as `transfer`** (4 rows): purchases or personal? Recategorize.
- [ ] **PayPal Credit after Sep 2025:** send statements, or confirm the balance stayed at $0.
- [ ] **2025 PayPal sale of the January 2025 PayPal Credit purchase:** record it (Stage 5) and link it to its lot.
- [ ] **Refunds of 2024 purchases** (early 2025): stay `cost_of_goods`; mark reviewed with a note (nothing to apply). Optional code change: hide owner-reviewed refunds from "Refunds not applied to a purchase".
- [ ] **Notes on rows locked to AI** for the store-credit and storage-unit work (listed in the session; owner adds them).

- [ ] **2025 wallet statements (optional evidence):** the Zelle (Jan–May), Venmo (Jan–Jul) and Apple Cash sales were recorded from the sheet without a matching deposit in the bank feed. Statements of the unsynced checking account, Venmo and Apple Cash would confirm them.
- [ ] **2025 card breaks (Stage 7):** the sheet's "Card Break" rows (55, incl. one Nov row first labelled Cash; owner confirmed it is a card break) list sealed product opened for cards, with cost and no sale. Each becomes a breakdown of its lots into the cards pulled; the single-card sales then link to those cards.
- [ ] **2025 PayPal non-sale receipts:** shopping cashback that paid the PayPal Credit balance, parcel-insurance claim payouts, small bank-named payouts: owner/preparer to classify.
- [ ] **2026 PayPal:** a 4-line bundle recorded on the wrong date/platform matches a June PayPal receipt (re-date, set PayPal); November 2026 statement needed.
- [ ] **Code (bug):** `sales` has a unique index on `(user_id, external_order_id)`, but `recordBundleSale` copies the order ID onto every line, so any multi-line bundle with an order ID fails. AI-written bundles keep the ID on `sale_bundles` only and leave it null on the lines.

## Useful tools in the app

- **Apply to a purchase** (on a cost-of-goods refund): returns (units back, restocking fee kept out of inventory) or price adjustments, with a purchase search by merchant or amount.
- **Add cost** on a lot: grading, shipping to grader, other (e.g. launch fees on a win).
- **Breakdown Inventory**: one lot → many items (boxes, storage units, collections).
- **Attribute to a sale**: a direct cost paid for one sale (profit only; taxes unchanged).
- **Link** on a sale: takes units from the item's lots, oldest first.
