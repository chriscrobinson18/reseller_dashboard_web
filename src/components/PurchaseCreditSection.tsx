import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Package, Undo2, X } from 'lucide-react'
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

/**
 * Shown on a Cost of Goods refund. Applies it to the purchase it came from as a
 * purchase credit (price match, partial refund where the goods were kept,
 * rebate): the purchase's lots get cheaper, so every sale from them shows the
 * true profit. Taxes don't change; the refund already counts as cost of goods.
 * See docs/features/inventory.md#purchase-credits.
 */
export default function PurchaseCreditSection({ transactionId, amount, pending, netZeroPaired }: Props) {
  const qc = useQueryClient()
  const [picking, setPicking] = useState(false)
  const [chargeId, setChargeId] = useState<string | null>(null)
  const [applyAmount, setApplyAmount] = useState('')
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

  const parsedAmount = parseFloat(applyAmount)
  const { data: plan, error: planError, isFetching: planLoading } = useQuery({
    queryKey: ['credit-plan', transactionId, chargeId, parsedAmount],
    enabled: !!chargeId && parsedAmount > 0,
    retry: false,
    queryFn: () => planPurchaseCredit({ creditTransactionId: transactionId, chargeTransactionId: chargeId!, amount: parsedAmount }),
  })

  function invalidate() {
    qc.invalidateQueries({ queryKey: ['lots-for-tx'] })
    qc.invalidateQueries({ queryKey: ['items'] })
    qc.invalidateQueries({ queryKey: ['sales'] })
    qc.invalidateQueries({ queryKey: ['credit-plan'] })
  }

  const apply = useMutation({
    mutationFn: () => applyPurchaseCredit({ creditTransactionId: transactionId, chargeTransactionId: chargeId!, amount: parsedAmount }),
    onSuccess: () => { invalidate(); setPicking(false); setChargeId(null); setApplyAmount(''); setError(null) },
    onError: (e: Error) => setError(e.message),
  })

  const remove = useMutation({
    mutationFn: (lotId: string) => removePurchaseCredit(transactionId, lotId),
    onSuccess: invalidate,
    onError: (e: Error) => setError(e.message),
  })

  if (netZeroPaired) return null

  const soldUnits = plan?.lots.reduce((s, l) => s + l.sold, 0) ?? 0

  return (
    <div className="border-t border-gray-100 pt-4">
      <div className="flex items-center justify-between mb-2">
        <div className="text-xs font-semibold text-gray-500 uppercase tracking-wide">Purchase credit</div>
        {!picking && remaining > 0 && !pending && (
          <button
            onClick={() => { setPicking(true); setApplyAmount(remaining.toFixed(2)); setError(null) }}
            className="flex items-center gap-1 text-xs font-medium text-blue-600 hover:text-blue-800"
          >
            <Undo2 size={12} /> Apply to a purchase
          </button>
        )}
      </div>

      <p className="text-xs text-gray-400 mb-2">
        For a price match, rebate or partial refund where you <strong>kept</strong> the goods: lowers the cost of that
        purchase&apos;s inventory so sale profit is right. Returned items are different: reduce the lot&apos;s quantity instead.
      </p>

      {pending && <div className="text-xs text-amber-700 mb-2">This refund is still pending. Apply it once it posts.</div>}

      {isLoading ? (
        <div className="text-xs text-gray-400">Loading…</div>
      ) : applied.length === 0 ? (
        !picking && <div className="text-xs text-gray-400 bg-gray-50 rounded-lg p-3">Not applied to any purchase yet.</div>
      ) : (
        <div className="space-y-1.5">
          {applied.map(lot => (
            <div key={lot.id} className="flex items-center gap-2 bg-gray-50 rounded-lg px-3 py-2">
              <Package size={12} className="text-gray-500 shrink-0" />
              <div className="flex-1 min-w-0">
                <div className="text-xs font-medium text-gray-900 truncate">{lot.items?.name ?? 'Item'}</div>
                <div className="text-xs text-gray-400">
                  {lot.quantity_purchased} × {formatUSD(lot.unit_cost)} now · {lot.quantity_remaining} left
                </div>
              </div>
              <div className="text-xs font-medium tabular-nums text-green-700">−{formatUSD(lot.allocated_amount)}</div>
              <button
                onClick={() => remove.mutate(lot.id)}
                disabled={remove.isPending}
                className="text-gray-300 hover:text-red-500 p-1 disabled:opacity-50"
                title="Take this credit off the lot"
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
          <div className="flex items-center gap-2">
            <label className="text-xs text-gray-600 shrink-0">Credit</label>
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

          <div>
            <div className="text-xs font-medium text-gray-700 mb-1">Which purchase was it for?</div>
            {candLoading ? (
              <div className="text-xs text-gray-400">Loading purchases…</div>
            ) : candidates.length === 0 ? (
              <div className="text-xs text-gray-400">No Cost of Goods purchases with inventory lots in the 180 days before this refund.</div>
            ) : (
              <div className="max-h-48 overflow-y-auto border border-gray-100 rounded-lg divide-y divide-gray-100">
                {candidates.map(c => (
                  <button
                    key={c.id}
                    onClick={() => { setChargeId(c.id); setError(null) }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-gray-50 ${chargeId === c.id ? 'bg-blue-50' : ''}`}
                  >
                    <span className="min-w-0 truncate">
                      {c.sameMerchant && <span className="text-green-700 font-medium mr-1">Same merchant ·</span>}
                      {c.merchant ?? '—'} · {formatDate(c.date)}
                    </span>
                    <span className="tabular-nums text-gray-700 shrink-0">{formatUSD(Math.abs(c.amount))}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {chargeId && (
            planLoading ? (
              <div className="text-xs text-gray-400">Working out the new costs…</div>
            ) : planError ? (
              <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{(planError as Error).message}</div>
            ) : plan && (
              <div className="space-y-1">
                <div className="text-xs font-medium text-gray-700">New cost per unit</div>
                {plan.lots.map(l => (
                  <div key={l.lotId} className="flex justify-between gap-2 text-xs">
                    <span className="min-w-0 truncate text-gray-700">{l.quantity} × {l.itemName}</span>
                    <span className="tabular-nums shrink-0">
                      <span className="text-gray-400 line-through mr-1">{formatUSD(l.oldUnitCost)}</span>
                      {formatUSD(l.newUnitCost)}
                    </span>
                  </div>
                ))}
                {soldUnits > 0 && (
                  <div className="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-1">
                    {soldUnits} unit{soldUnits === 1 ? ' has' : 's have'} already sold; their profit will update too.
                  </div>
                )}
              </div>
            )
          )}

          {error && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</div>}

          <div className="flex gap-2 justify-end">
            <button
              onClick={() => { setPicking(false); setChargeId(null); setError(null) }}
              className="text-xs px-3 py-1.5 rounded-lg border border-gray-200 text-gray-600 hover:bg-gray-50"
            >
              Cancel
            </button>
            <button
              onClick={() => apply.mutate()}
              disabled={!plan || !!planError || apply.isPending}
              className="text-xs px-3 py-1.5 rounded-lg bg-gray-900 text-white font-medium hover:bg-gray-700 disabled:opacity-40"
            >
              {apply.isPending ? 'Applying…' : 'Apply credit'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
