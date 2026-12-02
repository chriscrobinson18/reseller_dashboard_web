import { describe, it, expect } from 'vitest'
import { splitLotCost, tiersTotal, basisFromAdjustments, netLotFunding, distributeCredit, unitCostAfterCredits, splitPurchaseCredit } from '../lotCost'

describe('splitLotCost', () => {
  it('pushes the remainder cent onto the last unit', () => {
    // The motivating case: 3 for $10.00 must not become 3 × $3.33 = $9.99.
    expect(splitLotCost(10, 3)).toEqual([
      { quantity: 2, unitCost: 3.33 },
      { quantity: 1, unitCost: 3.34 },
    ])
  })

  it('returns a single tier when the cost divides evenly', () => {
    expect(splitLotCost(9.99, 3)).toEqual([{ quantity: 3, unitCost: 3.33 }])
    expect(splitLotCost(10, 4)).toEqual([{ quantity: 4, unitCost: 2.5 }])
  })

  it('handles a quantity of one', () => {
    expect(splitLotCost(10, 1)).toEqual([{ quantity: 1, unitCost: 10 }])
  })

  it('spreads multiple remainder cents across multiple units', () => {
    // 1000 cents / 7 = 142 base, remainder 6 → 1 unit at $1.42, 6 at $1.43.
    expect(splitLotCost(10, 7)).toEqual([
      { quantity: 1, unitCost: 1.42 },
      { quantity: 6, unitCost: 1.43 },
    ])
  })

  it('handles a zero total', () => {
    expect(splitLotCost(0, 3)).toEqual([{ quantity: 3, unitCost: 0 }])
  })

  it('orders the cheaper tier first so FIFO consumes base price first', () => {
    const [first, second] = splitLotCost(10, 3)
    expect(first.unitCost).toBeLessThan(second.unitCost)
  })

  it('rejects a non-positive or non-finite quantity', () => {
    expect(splitLotCost(10, 0)).toEqual([])
    expect(splitLotCost(10, -1)).toEqual([])
    expect(splitLotCost(10, NaN)).toEqual([])
    expect(splitLotCost(NaN, 3)).toEqual([])
  })

  it('always sums back to the requested total, to the cent', () => {
    for (let qty = 1; qty <= 25; qty++) {
      for (const total of [10, 9.99, 0.01, 123.45, 7, 100, 33.33]) {
        expect(tiersTotal(splitLotCost(total, qty))).toBeCloseTo(total, 10)
      }
    }
  })
})

describe('basisFromAdjustments', () => {
  it('leaves the basis untouched when there are no adjustments', () => {
    expect(basisFromAdjustments(10, 1, [])).toEqual({ unitCost: 10, totalBasis: 10 })
    expect(basisFromAdjustments(3.33, 3, [])).toEqual({ unitCost: 3.33, totalBasis: 9.99 })
  })

  // The motivating case: a $10 Zekrom, $20 to grade it, $5 to ship it to PSA.
  it('capitalizes adjustments into a single-unit lot exactly', () => {
    expect(basisFromAdjustments(10, 1, [20, 5])).toEqual({ unitCost: 35, totalBasis: 35 })
  })

  it('spreads an adjustment across a multi-unit lot', () => {
    expect(basisFromAdjustments(10, 4, [20])).toEqual({ unitCost: 15, totalBasis: 60 })
  })

  it('keeps totalBasis exact when the per-unit share does not divide evenly', () => {
    // $10/unit × 3 + $10 = $40 across 3 units. $13.33/unit only accounts for
    // $39.99, so the unit figure rounds but the total must stay honest.
    const { unitCost, totalBasis } = basisFromAdjustments(10, 3, [10])
    expect(totalBasis).toBe(40)
    expect(unitCost).toBe(13.33)
    expect(unitCost * 3).toBeLessThan(totalBasis)
  })

  // The property the invariant exists for: recomputing from scratch means an
  // adjustment can be added and removed forever without the basis drifting.
  it('returns to the original basis when an adjustment is removed', () => {
    const initial = 7.77
    const before = basisFromAdjustments(initial, 3, [])
    const withAdj = basisFromAdjustments(initial, 3, [19.99])
    const after = basisFromAdjustments(initial, 3, [])
    expect(withAdj.totalBasis).toBeCloseTo(before.totalBasis + 19.99, 10)
    expect(after).toEqual(before)
  })

  it('does not drift across many add/remove cycles', () => {
    const amounts: number[] = []
    for (let i = 0; i < 50; i++) amounts.push(0.07)
    const loaded = basisFromAdjustments(3.33, 3, amounts)
    expect(loaded.totalBasis).toBeCloseTo(9.99 + 3.5, 10)
    expect(basisFromAdjustments(3.33, 3, [])).toEqual({ unitCost: 3.33, totalBasis: 9.99 })
  })

  it('guards against a zero or invalid quantity', () => {
    expect(basisFromAdjustments(10, 0, [5])).toEqual({ unitCost: 0, totalBasis: 0 })
    expect(basisFromAdjustments(NaN, 2, [5])).toEqual({ unitCost: 0, totalBasis: 0 })
  })
})


describe('netLotFunding', () => {
  it('subtracts credits (positive transactions) from charges', () => {
    expect(netLotFunding([
      { allocatedAmount: 100, transactionAmount: -100 },
      { allocatedAmount: 20.01, transactionAmount: 20.01 },
    ])).toBe(79.99)
  })
  it('also takes a return fee off (cost of returned units the refund did not cover)', () => {
    // 3 × $100 bought, 1 returned for a $90 refund: $10 fee → 2 kept units still cost $200.
    expect(netLotFunding([
      { allocatedAmount: 300, transactionAmount: -300 },
      { allocatedAmount: 90, transactionAmount: 90, returnFee: 10 },
    ])).toBe(200)
  })
  it('is the plain sum with no credits', () => {
    expect(netLotFunding([{ allocatedAmount: 10, transactionAmount: -10 }, { allocatedAmount: 2.5, transactionAmount: -30 }])).toBe(12.5)
  })
})

describe('distributeCredit', () => {
  // $100.00 for 3 units → splitLotCost tiers: 2 × $33.33 + 1 × $33.34.
  const tierLots = [
    { lotId: 'a', quantity: 2, grossCents: 6666 },
    { lotId: 'b', quantity: 1, grossCents: 3334 },
  ]

  it('lands tier lots on exact unit prices: $20.01 off → 2 × $26.66 + 1 × $26.67', () => {
    const s = distributeCredit(tierLots, 2001)
    expect(s.reduce((t, x) => t + x.creditCents, 0)).toBe(2001)
    const netA = 6666 - s[0].creditCents
    const netB = 3334 - s[1].creditCents
    expect(netA % 2).toBe(0)
    expect([netA / 2, netB]).toEqual([2666, 2667])
  })

  it('moves a cent onto the single-unit lot when the proportional split leaves a multi-unit lot uneven', () => {
    // Proportional alone gives lot a 1333 (net 5333, odd for 2 units); the second pass fixes it.
    const s = distributeCredit(tierLots, 2000)
    expect(s.reduce((t, x) => t + x.creditCents, 0)).toBe(2000)
    expect((6666 - s[0].creditCents) % 2).toBe(0)
    expect(6666 - s[0].creditCents + 3334 - s[1].creditCents).toBe(8000)
  })

  it('a single lot takes the whole credit', () => {
    expect(distributeCredit([{ lotId: 'x', quantity: 1, grossCents: 5000 }], 1250)).toEqual([{ lotId: 'x', creditCents: 1250 }])
  })

  it('splits proportionally across different items in one purchase', () => {
    const s = distributeCredit([
      { lotId: 'a', quantity: 1, grossCents: 30000 },
      { lotId: 'b', quantity: 1, grossCents: 10000 },
    ], 4000)
    expect(s).toEqual([{ lotId: 'a', creditCents: 3000 }, { lotId: 'b', creditCents: 1000 }])
  })

  it('always sums to the credit exactly', () => {
    const lots = [
      { lotId: 'a', quantity: 3, grossCents: 1001 },
      { lotId: 'b', quantity: 7, grossCents: 4999 },
      { lotId: 'c', quantity: 1, grossCents: 333 },
    ]
    for (const credit of [1, 17, 999, 2500, 6333]) {
      const s = distributeCredit(lots, credit)
      expect(s.reduce((t, x) => t + x.creditCents, 0)).toBe(credit)
      s.forEach((x, i) => { expect(x.creditCents).toBeGreaterThanOrEqual(0); expect(x.creditCents).toBeLessThanOrEqual(lots[i].grossCents) })
    }
  })

  it('rejects a credit larger than the lots, zero credits and purchases without lots', () => {
    expect(() => distributeCredit([{ lotId: 'a', quantity: 1, grossCents: 100 }], 101)).toThrow()
    expect(() => distributeCredit([{ lotId: 'a', quantity: 1, grossCents: 100 }], 0)).toThrow()
    expect(() => distributeCredit([], 50)).toThrow()
  })
})

describe('unitCostAfterCredits', () => {
  it('is the net per unit', () => {
    expect(unitCostAfterCredits(6666, 1334, 2)).toBe(26.66)
    expect(unitCostAfterCredits(5000, 0, 1)).toBe(50)
  })
  it('rounds to the cent when the net does not divide evenly', () => {
    expect(unitCostAfterCredits(1000, 0, 3)).toBe(3.33)
  })
})

describe('splitPurchaseCredit', () => {
  const lot = (lotId: string, quantity: number, unitCents: number, returned = 0) =>
    ({ lotId, quantity, unitCents, grossCents: quantity * unitCents, returned })

  it('no units returned → price adjustment across the purchase', () => {
    expect(splitPurchaseCredit([lot('a', 1, 30000), lot('b', 1, 10000)], 4000)).toEqual([
      { lotId: 'a', creditCents: 3000, feeCents: 0 },
      { lotId: 'b', creditCents: 1000, feeCents: 0 },
    ])
  })

  it('full refund for 1 returned unit → no fee, kept units keep their price', () => {
    expect(splitPurchaseCredit([lot('a', 3, 10000, 1)], 10000)).toEqual([{ lotId: 'a', creditCents: 10000, feeCents: 0 }])
  })

  it('restocking fee: $90 back for a $100 unit → $10 fee', () => {
    expect(splitPurchaseCredit([lot('a', 3, 10000, 1)], 9000)).toEqual([{ lotId: 'a', creditCents: 9000, feeCents: 1000 }])
  })

  it('returned item from a mixed order: only that lot is credited', () => {
    expect(splitPurchaseCredit([lot('a', 1, 5000), lot('b', 2, 2500, 2)], 5000)).toEqual([
      { lotId: 'a', creditCents: 0, feeCents: 0 },
      { lotId: 'b', creditCents: 5000, feeCents: 0 },
    ])
  })

  it('refund above the returned cost (tax refunded) → excess lowers the kept units', () => {
    // 2 × $100, 1 returned, $108 back: $100 for the return, $8 off the kept unit.
    expect(splitPurchaseCredit([lot('a', 2, 10000, 1)], 10800)).toEqual([{ lotId: 'a', creditCents: 10800, feeCents: 0 }])
  })

  it('excess with nothing kept is refused', () => {
    expect(() => splitPurchaseCredit([lot('a', 1, 10000, 1)], 10800)).toThrow()
  })

  it('rejects returning more units than the lot holds', () => {
    expect(() => splitPurchaseCredit([lot('a', 2, 10000, 3)], 100)).toThrow()
  })

  it('credits and fees always add up to the returned cost when the refund is short', () => {
    const lots = [lot('a', 3, 3333, 2), lot('b', 5, 1999, 1), lot('c', 1, 777)]
    const r = splitPurchaseCredit(lots, 5000)
    expect(r.reduce((s, x) => s + x.creditCents, 0)).toBe(5000)
    expect(r.reduce((s, x) => s + x.creditCents + x.feeCents, 0)).toBe(2 * 3333 + 1999)
    expect(r[2]).toEqual({ lotId: 'c', creditCents: 0, feeCents: 0 })
  })
})
