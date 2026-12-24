import type { PaymentSplit } from './paymentMethods'

/** null = not reviewed; 'ai_reviewed' = checked/changed by an AI assistant; 'owner_reviewed' = confirmed by the owner (locked). */
export type ReviewStatus = 'ai_reviewed' | 'owner_reviewed'

export interface Transaction {
  id: string
  user_id: string
  /** Owner-set display name (never written by Plaid sync); merchant keeps the bank descriptor. */
  custom_merchant?: string | null
  plaid_transaction_id?: string
  date: string // 'yyyy-MM-dd'
  amount: number // negative = expense, positive = income
  gross_amount?: number
  merchant?: string
  type?: string
  source: 'plaid' | 'manual' | 'csv_import'
  platform?: string
  record_type: 'transaction' | 'settlement'
  account_display?: string
  plaid_account_id?: string
  schedule_c_category?: string
  notes?: string
  net_zero_pair_id?: string
  related_sale_id?: string
  /**
   * Profit attribution only (2026-11-23): this charge (e.g. a label paid with
   * your own card) is a cost of that sale for profitability. NEVER read by any
   * Schedule C code: unlike related_sale_id, the row stays an ordinary expense.
   */
  profit_sale_id?: string | null
  /** Set on the payout/fee/shipping transactions auto-created by a bundle sale — see SaleBundle. */
  related_bundle_id?: string
  parent_settlement_id?: string
  csv_group_id?: string | null
  csv_transaction_id?: string
  receipt_url?: string
  plaid_category?: string
  created_at: string
  is_non_cash: boolean
  // ── Plaid metadata (populated by plaid_sync_transactions v32+; null when source ≠ 'plaid'). ──
  merchant_logo_url?: string | null
  merchant_website?: string | null
  merchant_entity_id?: string | null
  location_city?: string | null
  location_region?: string | null
  location_store_number?: string | null
  payment_channel?: 'online' | 'in store' | 'other' | string | null
  authorized_date?: string | null
  iso_currency_code?: string | null
  pending?: boolean
  pending_plaid_transaction_id?: string | null
  plaid_category_detailed?: string | null
  plaid_category_confidence?: 'LOW' | 'MEDIUM' | 'HIGH' | 'VERY_HIGH' | string | null
  plaid_metadata?: Record<string, unknown> | null
  trade_id?: string
  /** Who has checked this record: AI assistant, or the owner (owner-reviewed rows are locked in the database). */
  review_status?: ReviewStatus | null
  reviewed_at?: string | null
}

export interface Sale {
  id: string
  user_id: string
  item_id?: string
  item_name?: string | null
  /** Owner-set display name (never written by imports). See saleDisplayName. */
  custom_name?: string | null
  platform?: string
  source: 'manual' | 'csv_import' | 'plaid' | 'trade' | 'ebay'
  quantity: number
  sale_price: number
  fees: number
  /** Seller-paid postage deducted by the platform (eBay "Shipping labels"). Expense. */
  shipping_cost?: number
  /**
   * Shipping the BUYER paid the seller, when the platform reports it apart from
   * the item price (TCGplayer). Income, Schedule C Line 1. eBay's gross already
   * includes it inside sale_price, so eBay leaves this null.
   */
  shipping_charged?: number | null
  /** Itemized fee breakdown from eBay Order Earnings. Null for non-eBay sales. */
  fee_breakdown?: Record<string, number> | null
  /** Discount amount from eBay Order Earnings. Null when no discount. */
  discount?: number | null
  net_payout?: number
  external_order_id?: string
  /** How the buyer paid — see lib/paymentMethods.ts. Orthogonal to `platform`. */
  payment_method?: string | null
  /** Split-payment breakdown; set only when payment_method === 'split'. Bundle lines leave it null (the split lives on the bundle). */
  payments?: PaymentSplit[] | null
  /**
   * Client-side only, never persisted. A bundle line's share of its bundle's
   * order-level fees/shipping, allocated proportionally by line price.
   *
   * Kept separate from `fees`/`shipping_cost` rather than overwriting them: those
   * are genuinely 0 on a bundle line (the real charge lives once on the bundle),
   * and `EditSaleModal` seeds its form from them — overwriting would silently
   * persist an allocated share onto the line the first time someone edits it.
   */
  allocated_fees?: number
  allocated_shipping?: number
  /**
   * Client-side: total of bank/card charges attributed to this sale for profit
   * only (transactions.profit_sale_id), positive = cost. Not stored on the row.
   */
  direct_costs?: number
  inventory_status: 'ok' | 'oversold' | 'reconciled'
  return_status: null | 'none' | 'partial' | 'full'
  refunded_quantity: number
  refunded_amount?: number
  trade_id?: string
  /** Set when this line is part of a multi-item bundle sale — see SaleBundle. */
  bundle_id?: string
  sold_at: string
  created_at: string
  deleted_at?: string
  /** Who has checked this record: AI assistant, or the owner (owner-reviewed rows are locked in the database). */
  review_status?: ReviewStatus | null
  reviewed_at?: string | null
  // from joins
  items?: { id: string; name: string; category?: string } | null
  inventory_movements?: Array<{
    id: string
    quantity: number
    inventory_lots: { unit_cost: number; item_id: string } | null
  }>
}

/**
 * One sale event that disposes of several DIFFERENT inventory items for one
 * combined payout. Each item becomes its own `sales` row (source='manual',
 * `bundle_id` = this row's id) carrying its own user-entered price, so
 * per-item profit works unmodified. fees/shipping/payment_method live here,
 * not on the lines, because they're one number for the whole order — see the
 * migration comment in sale_bundles.sql for why.
 */
export interface SaleBundle {
  id: string
  user_id: string
  created_at: string
  deleted_at?: string
  sold_at: string // 'yyyy-MM-dd'
  platform?: string | null
  payment_method?: string | null
  /** Split-payment breakdown; set only when payment_method === 'split'. */
  payments?: PaymentSplit[] | null
  external_order_id?: string | null
  fees: number
  shipping_cost?: number | null
  notes?: string | null
}

export interface Item {
  id: string
  user_id: string
  name: string
  category?: string
  created_at: string
  deleted_at?: string
  inventory_lots?: InventoryLot[]
}

/**
 * One funding link between a lot and a transaction that paid for it.
 * A split-tender purchase produces several of these for the same lot.
 */
export interface InventoryLotTransaction {
  id: string
  user_id: string
  lot_id: string
  transaction_id: string
  /** Unsigned magnitude this transaction contributed to the lot's cost. */
  allocated_amount: number
  /** Purchase credits (refund links) only: units this refund took back out of the lot. */
  returned_quantity?: number
  /** Purchase credits only: returned units' cost the refund didn't cover (restocking fee). */
  return_fee?: number
  created_at: string
}

export type LotAdjustmentType = 'grading' | 'shipping_to_grader' | 'other'

/**
 * A cost added to a lot after creation and capitalized into its basis —
 * grading a card, shipping it to the grader. See `basisFromAdjustments` in
 * lib/lotCost.ts for how these roll into the lot's `unit_cost`.
 */
export interface LotCostAdjustment {
  id: string
  user_id: string
  lot_id: string
  transaction_id?: string | null
  /**
   * True when this adjustment posted its own cost_of_goods transaction. Only
   * those may be deleted along with the adjustment — a transaction that was
   * merely *linked* (a Plaid-synced PSA charge) is real financial history.
   */
  created_transaction: boolean
  adjustment_type: LotAdjustmentType
  /** Positive dollars. Basis increases only; negative adjustments are out of scope. */
  amount: number
  incurred_on: string // 'yyyy-MM-dd'
  grader?: string | null
  grade_received?: string | null
  notes?: string | null
  created_at: string
  deleted_at?: string | null
}

export interface InventoryLot {
  id: string
  user_id: string
  item_id: string
  /** Mirrors the primary link in `inventory_lot_transactions`; kept for iOS. */
  transaction_id?: string
  /** All funding links. Source of truth for the web client. */
  inventory_lot_transactions?: InventoryLotTransaction[]
  trade_id?: string
  /** Set when this lot is a single card that came from opening a sealed box. */
  box_opening_id?: string | null
  quantity_purchased: number
  quantity_remaining: number
  /** All-in current basis per unit, adjustments included. */
  unit_cost: number
  /** Per-unit basis before any adjustments; null on lots predating the column. */
  initial_unit_cost?: number | null
  /** Active (non-soft-deleted) capitalized costs behind `unit_cost`. */
  lot_cost_adjustments?: LotCostAdjustment[]
  purchase_date?: string | null
  created_at: string
  deleted_at?: string
  /** Who has checked this record: AI assistant, or the owner (owner-reviewed rows are locked in the database). */
  review_status?: ReviewStatus | null
  reviewed_at?: string | null
}

export interface Trade {
  id: string
  user_id: string
  created_at: string
  deleted_at?: string
  traded_at: string                          // 'yyyy-MM-dd'
  counterparty?: string
  given_fmv: number
  received_fmv: number
  cash_boot: number                          // signed; + you received, − you paid, 0 pure swap
  cash_transaction_id: string | null
  income_transaction_id: string | null
  cogs_transaction_id: string | null
  fmv_source_notes?: string
  notes?: string
}

export type BoxAllocationMethod = 'relative_fmv' | 'specific_id' | 'equal'

/**
 * Audit-trail row for one sealed-box-opening event. The resulting cards are
 * ordinary `inventory_lots` rows (`quantity_purchased = 1` each) tagged with
 * `box_opening_id` — see `docs/superpowers/specs/2026-06-23-box-opening-and-grading-design.md`.
 */
export interface BoxOpening {
  id: string
  user_id: string
  created_at: string
  deleted_at?: string | null
  opened_at: string                          // 'yyyy-MM-dd'
  box_name: string
  box_cost: number | null
  /** Mirrors the source lot's purchase transaction, if any — display only; no transaction is created by opening. */
  transaction_id: string | null
  allocation_method: BoxAllocationMethod | null
  /** The inventory_lots row this box was opened from — an existing item already in inventory. */
  source_lot_id: string | null
  /** How many units of the source lot were opened (usually 1). */
  quantity: number
  notes?: string | null
  /** 'open' = lazy breakdown in progress; 'closed' = finalized. */
  status: 'open' | 'closed'
}

export interface PlaidItem {
  id: string
  user_id: string | null
  item_id: string
  access_token: string
  institution_name: string | null
  institution_id: string | null
  last_synced_at: string | null
  cursor: string | null
  transactions_cursor: string | null
  created_at: string | null
  /** Added by the plaid_item_status migration. Treat absent column as 'active'. */
  status?: 'active' | 'login_required' | 'error'
  error_message?: string | null
}

export interface PlaidAccount {
  id: string
  user_id: string | null
  item_id: string
  account_id: string
  name: string | null
  mask: string | null
  subtype: string | null
  display_name: string | null
  sync_enabled: boolean
  created_at: string | null
}

export type CSVImportResult = {
  platform: string
  rows_parsed: number
  rows_skipped: number
  skipped_breakdown?: Record<string, number>
  amazon_format?: string  // 'transaction_view' | 'settlement_report'
  sales_upserted?: number
}

export type CSVSaleSyncResult = {
  created: number
  updated: number
  removed: number
  /** sync_csv_orders_to_sales v5+: soft-deleted sales left deleted. */
  skipped_deleted?: number
  /** v5+: rows the upsert failed on. */
  failed?: number
  /** v5+: live sales whose order no longer appears in the CSV rows (reported, never deleted). */
  orphans?: number
}

export type TcgPlayerImportResult = {
  platform: 'tcgplayer'
  received: number
  sales_upserted: number
  skipped: number
  failed: number
}

export interface CSVGroup {
  groupId: string
  platform: string
  transactions: Transaction[]
  /** Closing reserve carried forward from the previous group. Computed by buildCSVGroups. */
  priorBalance: number
}

// ── Plaid Dedup ──────────────────────────────────────────────────────────────

export interface OrphanedTransaction {
  id: string
  date: string
  amount: number
  merchant: string | null
  account_display: string | null
  plaid_transaction_id: string
  schedule_c_category: string | null
  notes: string | null
  receipt_url: string | null
  plaid_account_id: string | null
}

export interface FindOrphansResult {
  orphans: OrphanedTransaction[]
  scanned_accounts: number
  total_plaid_transactions: number
  warnings: string[]
}

/** Year-end inventory value for Schedule C Part III (traditional method).
 *  One row per tax year; beginning inventory = the prior year's row. */
export interface InventoryValuation {
  id: string
  user_id: string
  tax_year: number
  ending_inventory: number
  method: 'count' | 'estimate' | 'lots' | 'filed_return'
  notes: string | null
  created_at: string
  updated_at: string
}
