import { describe, it, expect } from 'vitest'
import {
  scheduleCExportRows, buildScheduleCTransactionsCSV, SCHEDULE_C_EXPORT_HEADERS,
  computeScheduleCSummary, buildScheduleCSummaryCSV,
} from '../csvExport'
import type { Transaction } from '../types'
import { computeSalesIncome } from '../salesIncome'
import type { SaleLedgerInput } from '../csvExport'

function sale(overrides: Partial<SaleLedgerInput> = {}): SaleLedgerInput {
  return {
    sale_price: 100, fees: 13, shipping_cost: 5, shipping_charged: null,
    refunded_amount: 0, sold_at: '2026-01-20', deleted_at: undefined,
    platform: 'ebay', item_name: 'Card', external_order_id: '01-1',
    ...overrides,
  }
}

function tx(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 't1',
    user_id: 'u1',
    date: '2026-01-15',
    amount: -50,
    source: 'manual',
    record_type: 'transaction',
    schedule_c_category: 'supplies',
    created_at: '2026-01-15T00:00:00Z',
    is_non_cash: false,
    ...overrides,
  }
}

// Column indices for readability
const [DATE, TYPE, CATEGORY, LINE, MERCHANT, PLATFORM, GROSS, AMOUNT, NOTES] = [0, 1, 2, 3, 4, 5, 6, 7, 8]

describe('scheduleCExportRows', () => {
  it('exports abs() amount with direction in the Type column', () => {
    const [expense] = scheduleCExportRows([tx({ amount: -50 })], [])
    expect(expense[TYPE]).toBe('Expense')
    expect(expense[AMOUNT]).toBe('50.00')

    const [income] = scheduleCExportRows([tx({ amount: 200, schedule_c_category: 'payout' })], [])
    expect(income[TYPE]).toBe('Income')
    expect(income[AMOUNT]).toBe('200.00')
  })

  it('maps the category to its Schedule C line and label', () => {
    const [row] = scheduleCExportRows([tx({ schedule_c_category: 'office_expense' })], [])
    expect(row[CATEGORY]).toBe('Office Expense')
    expect(row[LINE]).toBe('Line 18')
  })

  it('excludes settlement record_type rows', () => {
    const rows = scheduleCExportRows([tx({ record_type: 'settlement' })], [])
    expect(rows).toHaveLength(0)
  })

  it('excludes Non-Business (isExcluded) categories', () => {
    const rows = scheduleCExportRows([
      tx({ schedule_c_category: 'transfer' }),
      tx({ schedule_c_category: 'personal' }),
    ], [])
    expect(rows).toHaveLength(0)
  })

  it('excludes sale-derived rows (sale-linked, bundle-linked, csv_import): sales carry that money', () => {
    const rows = scheduleCExportRows([
      tx({ amount: 100, schedule_c_category: 'payout', related_sale_id: 's1', platform: 'ebay' }),
      tx({ amount: 80, schedule_c_category: 'payout', related_bundle_id: 'b1' }),
      tx({ amount: -9, schedule_c_category: 'commissions_fees', source: 'csv_import' }),
    ], [])
    expect(rows).toHaveLength(0)
  })

  it('emits income + fee + platform shipping + refund rows per sale (sales-based income)', () => {
    const rows = scheduleCExportRows([], [], [sale({ refunded_amount: 20 })])
    expect(rows.map(r => [r[TYPE], r[LINE], r[AMOUNT]])).toEqual([
      ['Income', 'Part I', '100.00'],
      ['Expense', 'Line 10', '13.00'],
      ['Expense', 'Line 27a', '5.00'],
      ['Expense', 'Part I', '20.00'],
    ])
    expect(rows[0][PLATFORM]).toBe('ebay')
    expect(rows[0][NOTES]).toBe('Order 01-1')
  })

  it('counts buyer-paid shipping (shipping_charged) as income, not expense', () => {
    const rows = scheduleCExportRows([], [], [sale({ sale_price: 3.18, fees: 0.92, shipping_cost: null, shipping_charged: 1.49, platform: 'tcgplayer' })])
    expect(rows.map(r => [r[TYPE], r[AMOUNT]])).toEqual([['Income', '4.67'], ['Expense', '0.92']])
  })

  it("uses the owner's rename (custom_name) as the sale's name, else the listing name", () => {
    const renamed = scheduleCExportRows([], [], [sale({ custom_name: 'Charizard UPC (cash + Zelle)', item_name: '1/2 Charizard X UPC' })])
    expect(renamed.every(r => r[MERCHANT] === 'Charizard UPC (cash + Zelle)')).toBe(true)
    const blank = scheduleCExportRows([], [], [sale({ custom_name: '  ' })])
    expect(blank[0][MERCHANT]).toBe('Card')
  })

  it('skips deleted sales and adds bundle-level fee/shipping rows once', () => {
    const rows = scheduleCExportRows([], [], [sale({ deleted_at: '2026-02-01' })], [
      { fees: 7, shipping_cost: 4, sold_at: '2026-01-21', platform: 'ebay', external_order_id: 'B9' },
    ])
    expect(rows.map(r => [r[TYPE], r[LINE], r[AMOUNT]])).toEqual([['Expense', 'Line 10', '7.00'], ['Expense', 'Line 27a', '4.00']])
  })

  it('includes uncategorized rows labeled Uncategorized with no line', () => {
    const [row] = scheduleCExportRows([tx({ schedule_c_category: undefined })], [])
    expect(row[CATEGORY]).toBe('Uncategorized')
    expect(row[LINE]).toBe('')
  })

  it('a refund categorized returns_allowances exports as Expense-direction under that category', () => {
    const [row] = scheduleCExportRows([tx({ amount: -30, schedule_c_category: 'returns_allowances' })], [])
    expect(row[TYPE]).toBe('Expense')
    expect(row[CATEGORY]).toBe('Returns & Allowances')
    expect(row[LINE]).toBe('Part I')
    expect(row[AMOUNT]).toBe('30.00')
  })

  it('does NOT apply the meals 50% multiplier (ledger shows the actual amount)', () => {
    const [row] = scheduleCExportRows([tx({ amount: -40, schedule_c_category: 'meals' })], [])
    expect(row[AMOUNT]).toBe('40.00')
  })

  it('prefers gross_amount for the Gross Amount column, falling back to abs(amount)', () => {
    const [withGross] = scheduleCExportRows([tx({ amount: -18, gross_amount: 20 })], [])
    expect(withGross[GROSS]).toBe('20.00')
    const [noGross] = scheduleCExportRows([tx({ amount: -18 })], [])
    expect(noGross[GROSS]).toBe('18.00')
  })

  it('sorts rows ascending by date', () => {
    const rows = scheduleCExportRows([
      tx({ id: 'b', date: '2026-03-01' }),
      tx({ id: 'a', date: '2026-01-01' }),
      tx({ id: 'c', date: '2026-02-01' }),
    ], [])
    expect(rows.map(r => r[DATE])).toEqual(['2026-01-01', '2026-02-01', '2026-03-01'])
  })

  it('carries merchant and notes through', () => {
    const [row] = scheduleCExportRows([tx({ merchant: 'USPS', notes: 'label' })], [])
    expect(row[MERCHANT]).toBe('USPS')
    expect(row[NOTES]).toBe('label')
  })
})

describe('buildScheduleCTransactionsCSV', () => {
  it('emits the header row followed by CRLF-delimited data', () => {
    const csv = buildScheduleCTransactionsCSV([tx({ amount: -12, schedule_c_category: 'supplies' })], [])
    const lines = csv.split('\r\n')
    expect(lines[0]).toBe(SCHEDULE_C_EXPORT_HEADERS.join(','))
    expect(lines[1]).toContain('Supplies')
    expect(lines[1]).toContain('12.00')
  })

  it('quotes cells containing commas', () => {
    const csv = buildScheduleCTransactionsCSV([tx({ merchant: 'Smith, Jones & Co' })], [])
    expect(csv).toContain('"Smith, Jones & Co"')
  })
})

describe('computeScheduleCSummary', () => {
  it('puts returns on Line 2 (never netted into Line 1 gross receipts)', () => {
    const s = computeScheduleCSummary([], [], computeSalesIncome([sale({ sale_price: 1000, fees: 0, shipping_cost: 0, refunded_amount: 150 })]))
    expect(s.grossReceipts).toBe(1000)
    expect(s.returns).toBe(150)
    expect(s.netReceipts).toBe(850)
  })

  it('a fully returned sale stays in Line 1 with the refund on Line 2 (nets to zero)', () => {
    const s = computeScheduleCSummary([], [], computeSalesIncome([sale({ sale_price: 250, fees: 0, shipping_cost: 0, refunded_amount: 250 })]))
    expect(s.grossReceipts).toBe(250)
    expect(s.returns).toBe(250)
    expect(s.netReceipts).toBe(0)
  })

  it('income comes from sales; sale-linked and csv_import transactions are not double counted', () => {
    const s = computeScheduleCSummary([
      tx({ amount: 500, schedule_c_category: 'payout', related_sale_id: 's1' }),   // Record Sale's payout row: audit only
      tx({ amount: -65, schedule_c_category: 'commissions_fees', related_sale_id: 's1' }),
      tx({ amount: 500, schedule_c_category: 'payout', source: 'csv_import' }),    // CSV payout row: audit only
      tx({ amount: 200, schedule_c_category: 'payout' }),                          // unlinked income still counts
    ], [], computeSalesIncome([sale({ sale_price: 500, fees: 65, shipping_cost: 8 })]))
    expect(s.grossReceipts).toBe(700)
    expect(s.expensesByLine['Line 10']).toBe(65)
    expect(s.expensesByLine['Line 27a']).toBe(8)
  })

  it('ledger export and summary tie out with sales (Line 1, 2, 10, 27a)', () => {
    const sales = [sale(), sale({ sale_price: 40, fees: 5, shipping_cost: 0, shipping_charged: 3, refunded_amount: 10 })]
    const rows = scheduleCExportRows([tx({ amount: -12, schedule_c_category: 'shipping_postage' })], [], sales)
    const sum = (line: string, type: string) => rows.filter(r => r[LINE] === line && r[TYPE] === type).reduce((a, r) => a + Number(r[AMOUNT]), 0)
    const s = computeScheduleCSummary([tx({ amount: -12, schedule_c_category: 'shipping_postage' })], [], computeSalesIncome(sales))
    expect(s.grossReceipts).toBeCloseTo(sum('Part I', 'Income'))       // 100 + 43
    expect(s.returns).toBeCloseTo(sum('Part I', 'Expense'))           // refunds
    expect(s.expensesByLine['Line 10']).toBeCloseTo(sum('Line 10', 'Expense'))
    expect(s.expensesByLine['Line 27a']).toBeCloseTo(sum('Line 27a', 'Expense')) // 5 platform + 12 card postage
  })

  it('a line that nets to a credit reduces total expenses instead of adding to it', () => {
    // Line 10 expense of 100; Line 25 (utilities) only a 40 credit, e.g. a refund larger than the charges.
    const s = computeScheduleCSummary([
      tx({ amount: -100, schedule_c_category: 'commissions_fees' }),
      tx({ amount: 40, schedule_c_category: 'utilities' }),
    ], [])
    expect(s.expensesByLine['Line 10']).toBe(100)
    expect(s.expensesByLine['Line 25']).toBe(-40)
    expect(s.totalExpenses).toBe(60)
  })

  it('with lot-based inventory, Line 4 is cost of goods SOLD (beginning + purchases − ending), not purchases', () => {
    const lotInventory = { beginning: 40, ending: 70, beginningAsOf: '2025-12-31', endingAsOf: '2026-11-30' }
    const s = computeScheduleCSummary([tx({ amount: -100, schedule_c_category: 'cost_of_goods' })], [], undefined, { lotInventory })
    expect(s.purchases).toBe(100)
    expect(s.cogs).toBe(70) // 40 + 100 − 70
    expect(s.partIII?.lotBased).toEqual({ beginningAsOf: '2025-12-31', endingAsOf: '2026-11-30' })
    const csv = buildScheduleCSummaryCSV([tx({ amount: -100, schedule_c_category: 'cost_of_goods' })], [], 'Year to date', undefined, { lotInventory })
    expect(csv).toContain('cost of goods SOLD')
    expect(csv).toContain('Inventory at end (2026-11-30),70.00')
    expect(csv).toContain('42,Cost of goods sold (Line 40 − Line 41) → Line 4,70.00')
  })

  it('takes COGS from cost_of_goods transactions (purchases), as a positive magnitude', () => {
    const s = computeScheduleCSummary([tx({ amount: -300, schedule_c_category: 'cost_of_goods' })], [])
    expect(s.cogs).toBe(300)
  })

  it('applies the 50% deduction to meals on Line 24b', () => {
    const s = computeScheduleCSummary([tx({ amount: -80, schedule_c_category: 'meals' })], [])
    expect(s.expensesByLine['Line 24b']).toBe(40)
    expect(s.totalExpenses).toBe(40)
  })

  it('aggregates shipping_postage and other_expense into Line 27a', () => {
    const s = computeScheduleCSummary([
      tx({ amount: -10, schedule_c_category: 'shipping_postage' }),
      tx({ amount: -5, schedule_c_category: 'other_expense' }),
    ], [])
    expect(s.expensesByLine['Line 27a']).toBe(15)
  })

  it('computes the full profit chain incl. home office on Line 30', () => {
    const s = computeScheduleCSummary([
      tx({ amount: 1000, schedule_c_category: 'payout' }),
      tx({ amount: -100, schedule_c_category: 'returns_allowances' }),
      tx({ amount: -300, schedule_c_category: 'cost_of_goods' }),
      tx({ amount: -50, schedule_c_category: 'advertising' }),
      tx({ amount: -200, schedule_c_category: 'home_office' }),
    ], [])
    expect(s.netReceipts).toBe(900)   // 1000 - 100
    expect(s.grossProfit).toBe(600)   // 900 - 300
    expect(s.grossIncome).toBe(600)
    expect(s.totalExpenses).toBe(50)  // advertising only; home office is separate
    expect(s.tentativeProfit).toBe(550)
    expect(s.homeOffice).toBe(200)
    expect(s.netProfit).toBe(350)     // 550 - 200
  })

  it('a refund against an expense category reduces that line (signed sum before abs)', () => {
    const s = computeScheduleCSummary([
      tx({ amount: -100, schedule_c_category: 'supplies' }),
      tx({ amount: 30, schedule_c_category: 'supplies' }), // refund
    ], [])
    expect(s.expensesByLine['Line 22']).toBe(70)
  })

  it('excludes settlement and Non-Business rows', () => {
    const s = computeScheduleCSummary([
      tx({ amount: 500, schedule_c_category: 'payout', record_type: 'settlement' }),
      tx({ amount: -40, schedule_c_category: 'personal' }),
      tx({ amount: -25, schedule_c_category: 'transfer' }),
    ], [])
    expect(s.grossReceipts).toBe(0)
    expect(s.totalExpenses).toBe(0)
    expect(s.netProfit).toBe(0)
  })

  it('reports uncategorized business rows separately, not in net profit', () => {
    const s = computeScheduleCSummary([
      tx({ amount: 1000, schedule_c_category: 'payout' }),
      tx({ amount: -60, schedule_c_category: undefined }),
    ], [])
    expect(s.netProfit).toBe(1000)
    expect(s.uncategorizedCount).toBe(1)
    expect(s.uncategorizedNet).toBe(-60)
  })
})

describe('buildScheduleCSummaryCSV', () => {
  it('emits a period/basis header and the Line/Description/Amount table with net profit', () => {
    const csv = buildScheduleCSummaryCSV([
      tx({ amount: 1000, schedule_c_category: 'payout' }),
      tx({ amount: -50, schedule_c_category: 'advertising' }),
    ], [], 'Year to Date')
    expect(csv).toContain('Schedule C Summary')
    expect(csv).toContain('Period,Year to Date')
    expect(csv).toContain('1,Gross receipts,1000.00')
    expect(csv).toContain('Line 8,Advertising,50.00')
    expect(csv).toContain('31,Net profit or (loss),950.00')
  })

  it('omits Part II lines with no activity', () => {
    const csv = buildScheduleCSummaryCSV([tx({ amount: -50, schedule_c_category: 'advertising' })], [], 'YTD')
    expect(csv).toContain('Line 8,Advertising')
    expect(csv).not.toContain('Line 22,Supplies')
  })
})

describe('net-zero pairs (aligned with the Dashboard, 2026-11-09)', () => {
  it('are excluded from both the ledger and the summary', () => {
    const txs = [tx({ amount: 300, schedule_c_category: 'payout', net_zero_pair_id: 'p1' }), tx({ amount: -40, schedule_c_category: 'supplies' })]
    expect(scheduleCExportRows(txs, [])).toHaveLength(1)
    const s = computeScheduleCSummary(txs, [])
    expect(s.grossReceipts).toBe(0)
    expect(s.expensesByLine['Line 22']).toBe(40)
  })
})

describe('trades under sales-based income', () => {
  it('pure swap nets to zero: FMV sale income vs the trade COGS leg; trade income leg not double counted', () => {
    const txs = [
      tx({ amount: 3000, schedule_c_category: 'payout', trade_id: 'tr1', is_non_cash: true }),
      tx({ amount: -3000, schedule_c_category: 'cost_of_goods', trade_id: 'tr1', is_non_cash: true }),
    ]
    const s = computeScheduleCSummary(txs, [], computeSalesIncome([sale({ sale_price: 3000, fees: 0, shipping_cost: 0, platform: 'trade' })]))
    expect(s.grossReceipts).toBe(3000)
    expect(s.cogs).toBe(3000)
    expect(s.grossProfit).toBe(0)
  })

  it('received boot: Line 1 = given FMV once, whether legs are tagged payout (legacy) or settlement', () => {
    // Give FMV 3000; receive FMV 2500 + 500 cash.
    const sales = computeSalesIncome([sale({ sale_price: 3000, fees: 0, shipping_cost: 0, platform: 'trade' })])
    for (const tag of ['payout', 'settlement']) {
      const txs = [
        tx({ amount: 2500, schedule_c_category: tag, trade_id: 'tr1', is_non_cash: true }),
        tx({ amount: -2500, schedule_c_category: 'cost_of_goods', trade_id: 'tr1', is_non_cash: true }),
        tx({ amount: 500, schedule_c_category: tag, trade_id: 'tr1', is_non_cash: false }),
      ]
      const s = computeScheduleCSummary(txs, [], sales)
      expect(s.grossReceipts).toBe(3000)
      expect(s.purchases).toBe(2500)
      expect(s.cogs).toBe(2500)
      expect(s.grossProfit).toBe(500)
      expect(scheduleCExportRows(txs, [], [sale({ sale_price: 3000, fees: 0, shipping_cost: 0, platform: 'trade' })])
        .filter(r => r.includes(2500) && r.includes(tag))).toHaveLength(0)
    }
  })
})

describe('Part III in the summary (traditional method)', () => {
  const purchases = [tx({ amount: -9000, schedule_c_category: 'cost_of_goods' })]
  it('Line 4 = Part III Line 42 when a tax year + valuations are given', () => {
    const s = computeScheduleCSummary(purchases, [], undefined, { taxYear: 2025, valuations: [{ tax_year: 2024, ending_inventory: 1000 }, { tax_year: 2025, ending_inventory: 4000 }] })
    expect(s.purchases).toBe(9000)
    expect(s.cogs).toBe(6000)
    expect(s.partIII?.complete).toBe(true)
  })
  it('without Part III options, Line 4 stays purchases (period-scoped exports)', () => {
    const s = computeScheduleCSummary(purchases, [])
    expect([s.cogs, s.partIII]).toEqual([9000, null])
  })
  it('CSV prints Part III lines and flags a missing value', () => {
    const csv = buildScheduleCSummaryCSV(purchases, [], 'Last Year', undefined, { taxYear: 2025, valuations: [{ tax_year: 2025, ending_inventory: 4000 }] })
    expect(csv).toContain('Traditional inventory method')
    expect(csv).toContain('INCOMPLETE')
    expect(csv).toContain('35,Inventory at beginning of year — NOT SET (treated as 0),0.00')
    expect(csv).toContain('42,Cost of goods sold (Line 40 − Line 41) → Line 4,5000.00')
    expect(csv).toContain('4,Cost of goods sold,5000.00')
  })
})
