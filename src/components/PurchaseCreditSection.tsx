import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Package, Search, Undo2, X } from 'lucide-react'
import { formatUSD, formatDate } from '../lib/utils'
import {
  applyPurchaseCredit,
  fetchCreditCandidateCharges,
  fetchLotsForTransaction,
  planPurchaseCredit,
  removePurchaseCredit,
} from '../lib/mutations'

interface Props {
  /** The refund: a positive Cost of Goods transaction. */
  transactionId: string
  amount: number
  pending?: boolean
  netZeroPaired?: boolean
}

/** "walmart", "129", "129.99", "$129" or "walmart 129" → matches merchant and/or amount. */
function matchesCandidate(c: { merchant: string | null; amount: number; date: string }, query: string): boolean {
  const terms = query.toLowerCase().replace(/[$,]/g, '').split(/\s+/).filter(Boolean)
  const amount = Math.abs(c.amount).toFixed(2)
  const merchant = (c.merchant ?? '').toLowerCase()
  return terms.every(t => (/^[\d.]+$/.test(t) ? amount.includes(t) : merchant.includes(t) || c.date.includes(t)))
}

/**
 * Shown on a Cost of Goods refund. Applies it to the purchase it came from:
 *  - items sent back: enter the units returned per lot; they leave inventory,
 *    and any cost the refund didn't cover (restocking fee) stays an expense;
 *  - goods kept (price match, rebate, partial refund): leave units at 0; the
 *    lots get cheaper.
 * Every sale from those lots then shows the true profit. Taxes don't change:
 * the refund already counts as cost of goods.
 * See docs/features/inventory.md#purchase-credits.
 */
export default function PurchaseCreditSection({ transactionId, amount, pending, netZeroPaired }: Props) {
  const qc = useQueryClient()
  const [picking, setPicking] = useState(false)
  const [search, setSearch] = useState('')
  const [chargeId, setChargeId] = useState<string | null>(null)
  const [applyAmount, setApplyAmount] = useState('')
  const [returned, setReturned] = useState<Record<string, number>>({})
  const [error, setError] = useState<string | null>(null)

  const { data: applied = [], isLoading } = useQuery({
    queryKey: ['lots-for-tx', transactionId],
    queryFn: () => fetchLotsForTransaction(transactionId),
  })
  const appliedTotal = applied.reduce((s, l) => s + l.allocated_amount, 0)
  const remaining = Math.round((amount - appliedTotal) * 100) / 100

  const { data: candidates = [], isLoading: candLoading } = useQuery({
    queryKey: ['credit-candidates', transactionId],
    enabled: picking,
    queryFn: () => fetchCreditCandidateCharges(transactionId),
  })
  const shown = useMemo(
    () => (search.trim() ? candidates.filter(c => matchesCandidate(c, search)) : candidates).slice(0, 100),
    [candidates, search],
  )
  const chosen = candidates.find(c => c.id === chargeId)

  // The chosen purchase's lots, for the "units returned" inputs.
  const { data: chargeLots = [] } = useQuery({
    queryKey: ['lots-for-tx', chargeId],
    enabled: !!chargeId,
    queryFn: () => fetchLotsForTransaction(chargeId!),
  })
  const returnable = chargeLots.filter(l => !l.box_opening_id && !l.returned_all)

  const parsedAmount = parseFloat(applyAmount)
  const returnedUnits = Object.fromEntries(Object.entries(returned).filter(([, n]) => n > 0))
  const { data: plan, error: planError, isFetching: planLoading } = useQuery({
    queryKey: ['credit-plan', transactionId, chargeId, parsedAmount, returnedUnits],
    enabled: !!chargeId && parsedAmount > 0,
    retry: false,
    queryFn: () => planPurchaseCredit({ creditTransactionId: transactionId, chargeTransactionId: chargeId!, amount: parsedAmount, returnedUnits }),
  })

  function invalidate() {
    qc.invalidateQueries({ queryKey: ['lots-for-tx'] })
    qc.invalidateQueries({ queryKey: ['items'] })
    qc.invalidateQueries({ queryKey: ['sales'] })
    qc.invalidateQueries({ queryKey: ['credit-plan'] })
  }

  function close() {
    setPicking(false); setChargeId(null); setSearch(''); setReturned({}); setApplyAmount(''); setError(null)
  }

  const apply = useMutation({
    mutationFn: () => applyPurchaseCredit({ creditTransactionId: transactionId, chargeTransactionId: chargeId!, amount: parsedAmount, returnedUnits }),
    onSuccess: () => { invalidate(); close() },
    onError: (e: Error) => setError(e.message),
  })

  const remove = useMutation({
    mutationFn: (lotId: string) => removePurchaseCredit(transactionId, lotId),
    onSuccess: invalidate,
    onError: (e: Error) => setError(e.message),
  })

  if (netZeroPaired) return null

  const soldUnits = plan?.lots.reduce((s, l) => s + l.sold, 0) ?? 0
  const anyReturned = Object.keys(returnedUnits).length > 0

  return (
    <div className="border-t border-gray-100 pt-4">
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Refund applied to purchase</div>
        {!picking && remaining > 0 && !pending && (
          <button
            onClick={() => { setPicking(true); setApplyAmount(remaining.toFixed(2)); setError(null) }}
            className="flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800"
          >
            <Undo2 size={12} /> Apply to a purchase
          </button>
        )}
      </div>

      {pending && <div className="text-xs text-amber-700 mb-2">This refund is still pending. Apply it once it posts.</div>}

      {isLoading ? (
        <div className="text-xs text-gray-400">Loading…</div>
      ) : applied.length === 0 ? (
        !picking && (
          <div className="text-xs text-gray-400 bg-gray-50 rounded-lg p-3">
            Not applied yet. Apply it to the purchase it came from: returned items leave inventory, and a price match or
            partial refund on goods you kept lowers their cost.
          </div>
        )
      ) : (
        <div className="space-y-1.5">
          {applied.map(lot => (
            <div key={lot.id} className="flex items-center gap-2 bg-gray-50 rounded-lg px-3 py-2">
              <Package size={12} className="text-gray-500 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium text-gray-900 truncate">{lot.items?.name ?? 'Item'}</div>
                <div className="text-xs text-gray-400">
                  {lot.link_returned_quantity > 0 && <span className="text-gray-600">{lot.link_returned_quantity} returned · </span>}
                  {lot.returned_all
                    ? 'all units returned (lot closed)'
                    : <>{lot.quantity_purchased} × {formatUSD(lot.unit_cost)} now · {lot.quantity_remaining} left</>}
                  {lot.link_return_fee > 0 && <span className="text-amber-700"> · fee {formatUSD(lot.link_return_fee)}</span>}
                </div>
              </div>
              <div className="text-xs font-medium tabular-nums text-green-700">−{formatUSD(lot.allocated_amount)}</div>
              <button
                onClick={() => remove.mutate(lot.id)}
                disabled={remove.isPending}
                className="text-gray-300 hover:text-red-500 p-1 disabled:opacity-50"
                title="Undo: put returned units back and restore the cost"
              >
                <X size={12} />
              </button>
            </div>
          ))}
          <div className="flex justify-between text-xs px-1">
            <span className="text-gray-400">Applied of {formatUSD(amount)}</span>
            <span className={`font-medium ${remaining < 0.01 ? 'text-green-600' : 'text-gray-700'}`}>{formatUSD(appliedTotal)}</span>
          </div>
        </div>
      )}

      {picking && (
        <div className="mt-3 border border-gray-200 rounded-xl p-3 space-y-3">
          {/* 1. Find the purchase */}
          {!chargeId ? (
            <div>
              <div className="text-xs font-medium text-gray-700 mb-1">Which purchase was it for?</div>
              <div className="relative mb-1.5">
                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  autoFocus
                  value={search}
                  onChange={e => setSearch(e.target.value)}
                  placeholder="Search merchant or amount, e.g. walmart 129"
                  className="w-full border border-gray-200 rounded-lg pl-8 pr-2 py-1.5 text-sm"
                />
              </div>
              {candLoading ? (
                <div className="text-xs text-gray-400">Loading purchases…</div>
              ) : shown.length === 0 ? (
                <div className="text-xs text-gray-400">
                  {candidates.length === 0
                    ? 'No Cost of Goods purchases with inventory lots in the year before this refund. Add the purchase\'s lots first.'
                    : 'No purchase matches that search.'}
                </div>
              ) : (
                <div className="max-h-56 overflow-y-auto border border-gray-100 rounded-lg divide-y divide-gray-100">
                  {shown.map(c => (
                    <button
                      key={c.id}
                      onClick={() => { setChargeId(c.id); setReturned({}); setError(null) }}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-gray-50"
                    >
                      <span className="min-w-0 truncate">
                        {c.sameMerchant && <span className="text-green-700 font-medium mr-1">Same merchant ·</span>}
                        {c.merchant ?? '—'} · {formatDate(c.date)} · {c.lotCount} lot{c.lotCount === 1 ? '' : 's'}
                      </span>
                      <span className="tabular-nums text-gray-700 shrink-0">{formatUSD(Math.abs(c.amount))}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2 text-xs bg-blue-50 rounded-lg px-3 py-2">
              <span className="min-w-0 truncate">
                {chosen?.merchant ?? 'Purchase'} · {chosen ? formatDate(chosen.date) : ''} · {chosen ? formatUSD(Math.abs(chosen.amount)) : ''}
              </span>
              <button onClick={() => { setChargeId(null); setReturned({}) }} className="text-blue-700 font-medium shrink-0">Change</button>
            </div>
          )}

          {/* 2. Units returned + amount */}
          {chargeId && (
            <>
              <div>
                <div className="text-xs font-medium text-gray-700 mb-1">Units sent back (leave 0 if you kept them)</div>
                <div className="space-y-1">
                  {returnable.map(l => (
                    <div key={l.id} className="flex items-center justify-between gap-2 text-xs">
                      <span className="min-w-0 truncate text-gray-700">
                        {l.items?.name ?? 'Item'} <span className="text-gray-400">· {l.quantity_remaining} of {l.quantity_purchased} unsold</span>
                      </span>
                      <input
                        type="number"
                        min={0}
                        max={l.quantity_remaining}
                        step={1}
                        value={returned[l.id] ?? 0}
                        onChange={e => {
                          const n = Math.max(0, Math.min(l.quantity_remaining, Math.floor(Number(e.target.value) || 0)))
                          setReturned(r => ({ ...r, [l.id]: n }))
                        }}
                        aria-label={`Units of ${l.items?.name ?? 'item'} returned`}
                        className="w-16 border border-gray-200 rounded px-1.5 py-0.5 text-right tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2">
                <label className="text-xs text-gray-600 shrink-0">Refund amount</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={applyAmount}
                  onChange={e => setApplyAmount(e.target.value)}
                  className="w-28 border border-gray-200 rounded-lg px-2 py-1 text-sm tabular-nums"
                />
                <span className="text-xs text-gray-400">of {formatUSD(remaining)} left</span>
              </div>

              {/* 3. Preview */}
              {planLoading ? (
                <div className="text-xs text-gray-400">Working out the new costs…</div>
              ) : planError ? (
                <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{(planError as Error).message}</div>
              ) : plan && (
                <div className="space-y-1">
                  <div className="text-xs font-medium text-gray-700">{anyReturned ? 'After the return' : 'New cost per unit'}</div>
                  {plan.lots.map(l => (
                    <div key={l.lotId} className="flex justify-between gap-2 text-xs">
                      <span className="min-w-0 truncate text-gray-700">
                        {l.quantity - l.returnUnits} × {l.itemName}
                        {l.returnUnits > 0 && <span className="text-gray-400"> ({l.returnUnits} returned)</span>}
                      </span>
                      <span className="tabular-nums shrink-0">
                        {l.newUnitCost === null ? (
                          <span className="text-gray-500">lot closes</span>
                        ) : l.newUnitCost === l.oldUnitCost ? (
                          formatUSD(l.newUnitCost)
                        ) : (
                          <><span className="text-gray-400 line-through mr-1">{formatUSD(l.oldUnitCost)}</span>{formatUSD(l.newUnitCost)}</>
                        )}
                      </span>
                    </div>
                  ))}
                  {plan.feeCents > 0 && (
                    <div className="text-xs text-gray-600 bg-gray-50 rounded-lg px-2.5 py-1.5 mt-1">
                      The refund is {formatUSD(plan.feeCents / 100)} less than the returned items cost. That difference
                      (restocking fee) stays an expense and isn&apos;t carried in inventory.
                    </div>
                  )}
                  {soldUnits > 0 && !anyReturned && (
                    <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1">
                      {soldUnits} unit{soldUnits === 1 ? ' has' : 's have'} already sold; their profit will update too.
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {error && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</div>}

          <div className="flex gap-2 justify-end">
            <button onClick={close} className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50">
              Cancel
            </button>
            <button
              onClick={() => apply.mutate()}
              disabled={!plan || !!planError || apply.isPending}
              className="text-xs px-3 py-1.5 rounded-lg bg-gray-900 text-white font-medium hover:bg-gray-700 disabled:opacity-40"
            >
              {apply.isPending ? 'Applying…' : 'Apply refund'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
