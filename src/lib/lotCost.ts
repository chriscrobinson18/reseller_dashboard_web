export interface LotCostTier {
  quantity: number
  unitCost: number
}

/**
 * Splits a lot's total cost across its units so the tiers sum to the total
 * *exactly* in whole cents.
 *
 * Resellers enter what the receipt/bank transaction says ("3 for $10.00"), but
 * `inventory_lots.unit_cost` is per-unit 2dp money. $10.00 / 3 = $3.33 stores a
 * lot worth $9.99, which under-reports COGS by a penny and stops the purchase
 * from reconciling against the $10.00 transaction. Instead the remainder cents
 * are pushed onto the last units: 2 × $3.33 + 1 × $3.34 = $10.00.
 *
 * Each returned tier becomes its own `inventory_lots` row, since one row can
 * only carry a single unit_cost. Cheapest tier is first, so FIFO consumes the
 * base price before the rounded-up units.
 *
 * @param totalCost dollars; rounded to the nearest cent before splitting
 * @param quantity  unit count; must be > 0
 */
export function splitLotCost(totalCost: number, quantity: number): LotCostTier[] {
  if (!Number.isFinite(totalCost) || !Number.isFinite(quantity) || quantity <= 0) return []

  const totalCents = Math.round(totalCost * 100)
  const baseCents = Math.floor(totalCents / quantity)
  const roundedUp = totalCents - baseCents * quantity // how many units absorb an extra cent

  const tiers: LotCostTier[] = []
  if (quantity - roundedUp > 0) {
    tiers.push({ quantity: quantity - roundedUp, unitCost: baseCents / 100 })
  }
  if (roundedUp > 0) {
    tiers.push({ quantity: roundedUp, unitCost: (baseCents + 1) / 100 })
  }
  return tiers
}

/** Sum of a split, in dollars — equals the requested total by construction. */
export function tiersTotal(tiers: LotCostTier[]): number {
  return tiers.reduce((cents, t) => cents + Math.round(t.unitCost * 100) * t.quantity, 0) / 100
}

export interface LotBasis {
  /** All-in per-unit basis, rounded to the cent — what `unit_cost` stores. */
  unitCost: number
  /** Exact all-in cost of the whole lot. Never rounded away. */
  totalBasis: number
}

/**
 * The lot's basis with its cost adjustments (grading, shipping to the grader)
 * folded in:
 *
 *   unit_cost = (initial_unit_cost × qty + Σ amounts) / qty
 *
 * Always call this with the lot's *full* set of active adjustments and write
 * the result — never add or subtract a delta from the stored `unit_cost`.
 * Recomputing from the invariant is what keeps a lot that's been adjusted and
 * un-adjusted a dozen times landing back on exactly its original basis; an
 * incremental version accumulates a rounding error every trip.
 *
 * Rounding: `unitCost` is 2dp money, so for qty > 1 it can't always express the
 * true per-unit share — `unitCost × qty` may sit up to (qty − 1) cents below
 * `totalBasis`. That's why `totalBasis` is returned separately and shown in the
 * UI: it's the honest number. For the case this feature exists to serve —
 * grading one individually identified card, qty 1 — both are exact.
 *
 * @param initialUnitCost per-unit basis at lot creation, before adjustments
 * @param quantityPurchased units in the lot; must be > 0
 * @param adjustmentAmounts positive dollar amounts of the active adjustments
 */
export function basisFromAdjustments(
  initialUnitCost: number,
  quantityPurchased: number,
  adjustmentAmounts: number[],
): LotBasis {
  if (!Number.isFinite(initialUnitCost) || !Number.isFinite(quantityPurchased) || quantityPurchased <= 0) {
    return { unitCost: 0, totalBasis: 0 }
  }

  // Integer cents throughout, like splitLotCost — float dollars would reintroduce
  // exactly the drift this function exists to prevent.
  const initialCents = Math.round(initialUnitCost * 100) * quantityPurchased
  const adjustmentCents = adjustmentAmounts.reduce(
    (s, a) => s + (Number.isFinite(a) ? Math.round(a * 100) : 0),
    0,
  )
  const totalCents = initialCents + adjustmentCents

  return {
    unitCost: Math.round(totalCents / quantityPurchased) / 100,
    totalBasis: totalCents / 100,
  }
}

// ── Purchase credits (price matches, partial refunds, rebates) ───────────────
//
// A purchase credit is a refund that lowers what was paid for goods that were
// KEPT: a price match, a partial refund for a damaged item, a mail-in rebate.
// It is a purchase allowance, so it reduces the cost of those goods
// (Treas. Reg. §1.471-3(b): cost is the invoice price less discounts and
// allowances). Returned units are different: they leave inventory, so they
// reduce the lot's quantity instead of its cost.
//
// The credit is stored as an `inventory_lot_transactions` row pointing at the
// refund (a positive transaction). The link's `allocated_amount` stays a
// magnitude; the sign comes from the transaction: charges (amount < 0) fund
// the lot, credits (amount > 0) reduce it.

/**
 * A lot's net purchase cost from its funding links: charges minus credits.
 * A credit that took units back (a return) also carries the part of those
 * units' cost the refund didn't cover (`returnFee`, e.g. a restocking fee):
 * that money left inventory as an expense, so it comes off too.
 */
export function netLotFunding(links: Array<{ allocatedAmount: number; transactionAmount: number; returnFee?: number }>): number {
  const cents = links.reduce((s, l) => {
    const c = Math.round(l.allocatedAmount * 100)
    if (l.transactionAmount > 0) return s - c - Math.round((l.returnFee ?? 0) * 100)
    return s + c
  }, 0)
  return cents / 100
}

export interface CreditShare {
  lotId: string
  /** Whole cents of the credit assigned to this lot. */
  creditCents: number
}

/**
 * Splits a credit across one purchase's lots so the shares sum to the credit
 * exactly, in whole cents.
 *
 * Shares are proportional to what the purchase paid for each lot (largest
 * remainder). A lot's `unit_cost` is one 2dp price, so a lot of N units can
 * only hold a total divisible by N. A second pass moves cents onto
 * single-unit lots (or any lot that then divides evenly) so every lot lands on
 * an exact per-unit price where the purchase allows it. When it doesn't (a
 * single multi-unit lot), the per-unit price rounds by under a cent, the same
 * tolerance `basisFromAdjustments` documents.
 *
 * Throws when the credit exceeds what the lots cost.
 */
export function distributeCredit(
  lots: Array<{ lotId: string; quantity: number; grossCents: number }>,
  creditCents: number,
): CreditShare[] {
  const credit = Math.round(creditCents)
  if (lots.length === 0) throw new Error('This purchase has no inventory lots to apply the credit to')
  if (credit <= 0) throw new Error('Credit must be greater than $0.00')
  const gross = lots.reduce((s, l) => s + l.grossCents, 0)
  if (credit > gross) throw new Error('Credit is larger than what these lots cost')

  // 1. Proportional, largest remainder.
  const raw = lots.map(l => (credit * l.grossCents) / gross)
  const shares = raw.map(Math.floor)
  let left = credit - shares.reduce((s, c) => s + c, 0)
  const order = raw.map((r, i) => ({ i, frac: r - Math.floor(r) })).sort((a, b) => b.frac - a.frac)
  for (let k = 0; left > 0; k = (k + 1) % order.length) {
    const i = order[k].i
    if (shares[i] < lots[i].grossCents) { shares[i]++; left-- }
  }

  // 2. Make each lot's net divisible by its quantity where another lot can absorb the cents.
  const net = (i: number) => lots[i].grossCents - shares[i]
  for (let i = 0; i < lots.length; i++) {
    const r = net(i) % lots[i].quantity
    if (r === 0) continue
    // Give lot i r more cents of credit, take r cents back from a lot j that stays exact.
    const j = lots.findIndex((l, k) => k !== i && shares[k] >= r && (net(k) + r) % l.quantity === 0)
    if (j >= 0 && shares[i] + r <= lots[i].grossCents) {
      shares[i] += r
      shares[j] -= r
    }
  }

  return lots.map((l, i) => ({ lotId: l.lotId, creditCents: shares[i] }))
}

/**
 * Per-unit purchase price after credits — what `initial_unit_cost` stores.
 * Rounded to the cent; exact whenever the net divides evenly (see distributeCredit).
 */
export function unitCostAfterCredits(grossCents: number, creditCents: number, quantity: number): number {
  if (!Number.isFinite(quantity) || quantity <= 0) return 0
  return Math.round((grossCents - creditCents) / quantity) / 100
}

export interface CreditLotInput {
  lotId: string
  /** Units currently in the lot (before this return). */
  quantity: number
  /** The lot's purchase price per unit, in cents. */
  unitCents: number
  /** What the chosen purchase paid for this lot, in cents (weights a price adjustment). */
  grossCents: number
  /** Units sent back with this refund (0 = none). */
  returned: number
}

export interface CreditLotResult {
  lotId: string
  /** Refund cents applied to this lot. */
  creditCents: number
  /** Returned units' cost the refund didn't cover (restocking fee): an expense, not inventory. */
  feeCents: number
}

/**
 * Splits one refund across a purchase's lots, for returns, price adjustments
 * or both.
 *
 *  - No units returned: a price adjustment on everything (distributeCredit).
 *  - Units returned and the refund ≤ their cost: the refund covers the returned
 *    units; whatever it falls short of their cost is a fee (`feeCents`), so the
 *    kept units keep their price.
 *  - Units returned and the refund > their cost (tax or shipping refunded too):
 *    the returned units come off at cost and the excess is a price adjustment
 *    on the units kept.
 */
export function splitPurchaseCredit(lots: CreditLotInput[], amountCents: number): CreditLotResult[] {
  const amount = Math.round(amountCents)
  if (amount <= 0) throw new Error('Credit must be greater than $0.00')
  for (const l of lots) {
    if (!Number.isInteger(l.returned) || l.returned < 0 || l.returned > l.quantity) {
      throw new Error('Units returned must be a whole number no larger than the lot')
    }
  }
  const credit = new Map<string, number>(lots.map(l => [l.lotId, 0]))
  const fee = new Map<string, number>(lots.map(l => [l.lotId, 0]))
  const returnedCost = (l: CreditLotInput) => l.returned * l.unitCents
  const totalReturned = lots.reduce((s, l) => s + returnedCost(l), 0)

  if (totalReturned === 0) {
    for (const x of distributeCredit(lots.map(l => ({ lotId: l.lotId, quantity: l.quantity, grossCents: l.grossCents })), amount)) {
      credit.set(x.lotId, x.creditCents)
    }
  } else if (amount <= totalReturned) {
    const returning = lots.filter(l => l.returned > 0)
    for (const x of distributeCredit(returning.map(l => ({ lotId: l.lotId, quantity: 1, grossCents: returnedCost(l) })), amount)) {
      credit.set(x.lotId, x.creditCents)
    }
    for (const l of returning) fee.set(l.lotId, returnedCost(l) - credit.get(l.lotId)!)
  } else {
    for (const l of lots) credit.set(l.lotId, returnedCost(l))
    const kept = lots.filter(l => l.quantity - l.returned > 0)
    if (kept.length === 0) throw new Error('The refund is more than the returned items cost, and nothing from this purchase was kept')
    const excess = amount - totalReturned
    for (const x of distributeCredit(kept.map(l => ({ lotId: l.lotId, quantity: l.quantity - l.returned, grossCents: (l.quantity - l.returned) * l.unitCents })), excess)) {
      credit.set(x.lotId, credit.get(x.lotId)! + x.creditCents)
    }
  }
  return lots.map(l => ({ lotId: l.lotId, creditCents: credit.get(l.lotId)!, feeCents: fee.get(l.lotId)! }))
}
