import { useState, useMemo, useEffect, useDeferredValue, useRef, useCallback } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Search, Filter, ChevronDown, Plus, Pencil, Trash2, Tag, X, ExternalLink, Lock, Scale, Clock } from 'lucide-react'
import { SortableTh } from '../components/SortableTh'
import ColResizeHandle from '../components/ColResizeHandle'
import { useColumnWidths } from '../lib/columnWidths'
import { useSort, sortRows } from '../lib/sortRows'
import { supabase } from '../lib/supabase'
import { getPeriodRange, type PeriodPreset } from '../lib/periods'
import { resolveCategory, isSaleDerivedTransaction } from '../lib/categories'
import { parseSearchTerms, buildSearchIndex, matchesTerms } from '../lib/transactionSearch'
import { formatUSD, formatDate, formatShortDate, selectRange, merchantDisplayName } from '../lib/utils'
import { updateTransaction, deleteTransaction, unpairNetZero, renameTransaction } from '../lib/mutations'
import { useDelayedDelete } from '../lib/delayedDelete'
import PeriodPicker from '../components/PeriodPicker'
import CategoryBadge from '../components/CategoryBadge'
import { ReviewBadge, ReviewControl } from '../components/ReviewMarker'
import { setReviewStatus } from '../lib/mutations'
import SlideOver from '../components/SlideOver'
import ConfirmDialog from '../components/ConfirmDialog'
import AddTransactionModal from '../components/modals/AddTransactionModal'
import ManageCategoriesModal from '../components/modals/ManageCategoriesModal'
import TransactionInventorySection from '../components/TransactionInventorySection'
import PurchaseCreditSection from '../components/PurchaseCreditSection'
import ReceiptSection from '../components/ReceiptSection'
import { Field, inputCls } from '../components/Modal'
import TradeDetailSlideOver from '../components/TradeDetailSlideOver'
import MerchantAvatar from '../components/MerchantAvatar'
import { useSearchParams } from 'react-router-dom'
import { useTrade, useCustomCategories } from '../lib/queries'
import CategoryDropdown, { UNCATEGORIZED_SENTINEL } from '../components/CategoryDropdown'
import type { Transaction } from '../lib/types'
import { fetchAllRows } from '../lib/fetchAll'
import { NetZeroCandidates, NetZeroPairsView } from '../components/NetZeroMatch'
import LinkedRecords from '../components/LinkedRecords'
import ProfitSaleSection from '../components/ProfitSaleSection'
import { useDeepLink } from '../lib/nav'

// ─── Data ────────────────────────────────────────────────────────────────────

// Paged: PostgREST silently caps each response at 1000 rows (src/lib/fetchAll.ts).
async function fetchTransactions(start: string | null, end: string | null): Promise<Transaction[]> {
  return fetchAllRows<Transaction>((from, to) => {
    let q = supabase
      .from('transactions')
      .select('*')
      .order('date', { ascending: false })
      .order('id')
    if (start) q = q.gte('date', start)
    if (end) q = q.lte('date', end)
    return q.range(from, to)
  })
}

async function updateCategory(id: string, category: string | null) {
  const { error } = await supabase
    .from('transactions')
    .update({ schedule_c_category: category })
    .eq('id', id)
  if (error) throw error
}

async function updateNotes(id: string, notes: string) {
  const { error } = await supabase
    .from('transactions')
    .update({ notes })
    .eq('id', id)
  if (error) throw error
}

/** Assigns one category to many transactions in a single round-trip. */
async function bulkUpdateCategory(ids: string[], category: string | null) {
  if (ids.length === 0) return
  const { error } = await supabase
    .from('transactions')
    .update({ schedule_c_category: category })
    .in('id', ids)
  if (error) throw error
}

// ─── Sortable column header ──────────────────────────────────────────────────

// ─── Transaction detail slide-over ───────────────────────────────────────────

function TransactionDetail({ tx, onClose, onOpenTrade, onManage, onDelete }: { tx: Transaction; onClose: () => void; onOpenTrade: (id: string) => void; onManage: () => void; onDelete: (tx: Transaction) => void }) {
  const qc = useQueryClient()
  const ownerLocked = tx.review_status === 'owner_reviewed'
  const catLocked = !!tx.trade_id || ownerLocked
  const [notes, setNotes] = useState(tx.notes ?? '')
  const [editingCat, setEditingCat] = useState(false)
  const [editing, setEditing] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmUnpair, setConfirmUnpair] = useState(false)
  const unpairMutation = useMutation({
    mutationFn: () => unpairNetZero(tx.net_zero_pair_id!),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['transactions'] }); setConfirmUnpair(false); onClose() },
  })

  // Editable fields
  const [eDate, setEDate] = useState(tx.date)
  const [eAmount, setEAmount] = useState(String(Math.abs(tx.amount)))
  const [eDirection, setEDirection] = useState<'expense' | 'income'>(tx.amount < 0 ? 'expense' : 'income')
  const [eMerchant, setEMerchant] = useState(tx.merchant ?? '')

  // Rename (transactions.custom_merchant): works on bank rows too; sync never
  // overwrites it and `merchant` keeps the bank descriptor for matching.
  const [renaming, setRenaming] = useState(false)
  const [rName, setRName] = useState('')
  const renameMutation = useMutation({
    mutationFn: (name: string | null) => renameTransaction(tx.id, name),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['transactions'] }); setRenaming(false) },
  })

  const catMutation = useMutation({
    mutationFn: (cat: string | null) => updateCategory(tx.id, cat),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['transactions'] }),
  })

  const notesMutation = useMutation({
    mutationFn: (n: string) => updateNotes(tx.id, n),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['transactions'] }),
  })

  const saveMutation = useMutation({
    mutationFn: () => {
      const raw = parseFloat(eAmount)
      const signed = eDirection === 'expense' ? -Math.abs(raw) : Math.abs(raw)
      return updateTransaction({
        id: tx.id,
        date: eDate,
        amount: signed,
        merchant: eMerchant.trim() || null,
        type: tx.type ?? 'other',
        scheduleCCategory: tx.schedule_c_category ?? null,
        notes: tx.notes ?? null,
      })
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['transactions'] }); setEditing(false) },
  })


  const isExpense = tx.amount < 0
  const { data: customsInDetail = [] } = useCustomCategories()
  const cat = resolveCategory(tx.schedule_c_category, customsInDetail)
  const isPlaid = tx.source === 'plaid'
  const tradeQ = useTrade(tx.trade_id ?? null)

  return (
    <div className="space-y-4">
      {tx.trade_id && (
        <div className="mb-3 p-3 rounded-lg bg-purple-50 border border-purple-200 text-xs text-purple-900">
          {tradeQ.isLoading || !tradeQ.data ? (
            <div className="text-purple-700">
              {tradeQ.isLoading ? 'Loading trade…' : 'This transaction is part of a trade. Edit or delete it from the trade.'}
              <button
                type="button"
                onClick={() => { onClose(); onOpenTrade(tx.trade_id!) }}
                className="ml-2 underline font-medium"
              >
                Open trade
              </button>
            </div>
          ) : (
            <>
              <div className="font-medium mb-2">
                Trade · {formatDate(tradeQ.data.trade.traded_at)}
                {tradeQ.data.trade.counterparty && <> · {tradeQ.data.trade.counterparty}</>}
              </div>
              <div className="mb-1">
                <span className="text-purple-600 uppercase tracking-wide text-[10px] font-semibold mr-1">You gave</span>
                {tradeQ.data.givenSales.map(s => `${s.items?.name ?? '—'} × ${s.quantity}`).join(', ') || '—'}
              </div>
              <div className="mb-2">
                <span className="text-purple-600 uppercase tracking-wide text-[10px] font-semibold mr-1">You received</span>
                {tradeQ.data.receivedLots.map(l => `${l.items?.name ?? '—'} × ${l.quantity_purchased}`).join(', ') || '—'}
              </div>
              <button
                type="button"
                onClick={() => { onClose(); onOpenTrade(tx.trade_id!) }}
                className="underline font-medium"
              >
                Open trade
              </button>
            </>
          )}
        </div>
      )}
      {/* Action buttons */}
      <div className="flex gap-2">
        {!isPlaid && (
          <button
            onClick={() => {
              // Re-seed from the current tx: the panel now re-renders on refetch,
              // so fields captured at mount can be stale by the time Edit opens.
              if (!editing) {
                setEDate(tx.date)
                setEAmount(String(Math.abs(tx.amount)))
                setEDirection(tx.amount < 0 ? 'expense' : 'income')
                setEMerchant(tx.merchant ?? '')
              }
              setEditing(!editing)
            }}
            disabled={!!tx.trade_id}
            title={tx.trade_id ? 'Locked — part of a trade' : undefined}
            className="flex-1 flex items-center justify-center gap-1.5 border border-gray-200 rounded-lg py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Pencil size={13} /> {editing ? 'Cancel Edit' : 'Edit'}
          </button>
        )}
        <button
          onClick={() => setConfirmDelete(true)}
          disabled={!!tx.trade_id}
          title={tx.trade_id ? 'Locked — part of a trade' : undefined}
          className={`${isPlaid ? 'flex-1' : ''} flex items-center justify-center gap-1.5 border border-red-200 text-red-600 rounded-lg py-2 px-3 text-sm font-medium hover:bg-red-50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed`}
        >
          <Trash2 size={13} /> Delete
        </button>
      </div>

      {isPlaid && (
        <p className="text-xs text-gray-400">
          Bank-synced transaction: amount and date come from the bank (editable: name, category &amp; notes). Deleting removes it locally.
        </p>
      )}

      {/* Amount + merchant — editable when in edit mode */}
      {editing ? (
        <div className="bg-gray-50 rounded-xl p-4 space-y-3">
          <div className="flex gap-1 bg-gray-100 rounded-lg p-1">
            {(['expense', 'income'] as const).map(d => (
              <button
                key={d}
                type="button"
                onClick={() => setEDirection(d)}
                className={`flex-1 py-1.5 rounded-md text-xs font-medium capitalize transition-colors ${
                  eDirection === d
                    ? d === 'expense' ? 'bg-white text-red-600 shadow-sm' : 'bg-white text-green-600 shadow-sm'
                    : 'text-gray-500'
                }`}
              >
                {d === 'expense' ? 'Money Out' : 'Money In'}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Amount">
              <input type="number" step="0.01" min="0" value={eAmount} onChange={e => setEAmount(e.target.value)} className={inputCls} />
            </Field>
            <Field label="Date">
              <input type="date" value={eDate} onChange={e => setEDate(e.target.value)} className={inputCls} />
            </Field>
          </div>
          <Field label="Merchant">
            <input value={eMerchant} onChange={e => setEMerchant(e.target.value)} className={inputCls} />
          </Field>
          <button
            onClick={() => saveMutation.mutate()}
            disabled={saveMutation.isPending || !!tx.trade_id}
            title={tx.trade_id ? 'Locked — part of a trade' : undefined}
            className="w-full bg-gray-900 text-white rounded-lg py-2 text-sm font-medium hover:bg-gray-700 disabled:opacity-50 transition-colors"
          >
            {saveMutation.isPending ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      ) : (
        <div className="bg-gray-50 rounded-xl p-4">
          <div className={`text-2xl font-bold tabular-nums ${isExpense ? 'text-red-500' : 'text-green-600'}`}>
            {isExpense ? '-' : '+'}{formatUSD(Math.abs(tx.amount))}
          </div>
          <div className="flex items-center gap-3 mt-2">
            <MerchantAvatar logoUrl={tx.merchant_logo_url} merchant={tx.merchant ?? null} size={36} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                {tx.merchant_website ? (
                  <a
                    href={tx.merchant_website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm font-medium text-gray-900 hover:underline inline-flex items-center gap-1"
                  >
                    {merchantDisplayName(tx) || '—'}
                    <ExternalLink size={12} className="text-gray-400" />
                  </a>
                ) : (
                  <span className="text-sm font-medium text-gray-900">{merchantDisplayName(tx) || '—'}</span>
                )}
                {tx.pending && (
                  <span className="text-xs font-medium px-2 py-0.5 rounded-full border bg-amber-50 text-amber-700 border-amber-200">
                    Pending
                  </span>
                )}
              </div>
              {(() => {
                const authd = tx.authorized_date
                const showDual = authd && authd !== tx.date
                return showDual ? (
                  <div className="text-xs text-gray-500 mt-0.5">
                    Purchased {formatDate(authd)} · Posted {formatDate(tx.date)}
                  </div>
                ) : (
                  <div className="text-xs text-gray-500 mt-0.5">{formatDate(tx.date)}</div>
                )
              })()}
              {tx.pending && (
                <div className="text-xs text-gray-400 mt-0.5">Will finalize within a few days.</div>
              )}
              {tx.custom_merchant && tx.merchant && (
                <div className="text-xs text-gray-400 mt-0.5 break-words">{isPlaid ? 'Bank descriptor' : 'Original'}: {tx.merchant}</div>
              )}
              {renaming ? (
                <form
                  className="mt-2 flex gap-1.5"
                  onSubmit={e => { e.preventDefault(); renameMutation.mutate(rName.trim() && rName.trim() !== tx.merchant ? rName : null) }}
                >
                  <input autoFocus value={rName} onChange={e => setRName(e.target.value)} placeholder={tx.merchant ?? 'Name'}
                    className="min-w-0 flex-1 border border-gray-200 rounded-lg px-2 py-1 text-sm focus:outline-none focus:ring-2 focus:ring-gray-900" />
                  <button type="submit" disabled={renameMutation.isPending} className="px-2.5 py-1 rounded-lg bg-gray-900 text-white text-xs font-medium disabled:opacity-50">Save</button>
                  <button type="button" onClick={() => setRenaming(false)} className="px-2 py-1 text-xs text-gray-500">Cancel</button>
                </form>
              ) : (
                <div className="mt-1 flex gap-3 text-xs">
                  <button type="button" onClick={() => { setRName(merchantDisplayName(tx) ?? ''); setRenaming(true) }} className="text-blue-600 hover:text-blue-800 font-medium">
                    Rename
                  </button>
                  {tx.custom_merchant && (
                    <button type="button" disabled={renameMutation.isPending} onClick={() => renameMutation.mutate(null)} className="text-gray-500 hover:text-gray-700">
                      Use {isPlaid ? 'bank' : 'original'} name
                    </button>
                  )}
                </div>
              )}
              {renameMutation.error && <div className="text-xs text-red-600 mt-1">{(renameMutation.error as Error).message}</div>}
            </div>
          </div>
        </div>
      )}

      <ReviewControl table="transactions" id={tx.id} status={tx.review_status} reviewedAt={tx.reviewed_at} invalidate={[['transactions']]} />

      {/* Category */}
      <div>
        <div className="text-xs font-medium text-gray-500 mb-1.5">Schedule C Category</div>
        <div className="relative">
          <button
            onClick={() => !catLocked && setEditingCat(!editingCat)}
            disabled={catLocked}
            title={tx.trade_id ? 'Locked — part of a trade' : ownerLocked ? 'Reviewed by you — unlock to edit' : undefined}
            className="flex items-center gap-2 border border-gray-200 rounded-lg px-3 py-2 text-sm w-full text-left hover:border-gray-300 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {cat ? (
              <CategoryBadge value={tx.schedule_c_category} />
            ) : (
              <span className="text-gray-400 text-xs">No category</span>
            )}
            {!catLocked && <ChevronDown size={14} className="text-gray-400 ml-auto" />}
          </button>
          {!catLocked && editingCat && (
            <div className="absolute top-full left-0 right-0 z-10 mt-1">
              <CategoryDropdown
                current={tx.schedule_c_category}
                onSelect={(v) => { catMutation.mutate(v); setEditingCat(false) }}
                onManage={() => { setEditingCat(false); onManage() }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Details grid */}
      <div className="grid grid-cols-2 gap-3 text-xs">
        {[
          { label: 'Source', value: tx.source },
          { label: 'Account', value: tx.account_display || '—' },
          { label: 'Platform', value: tx.platform || '—' },
          { label: 'Type', value: tx.record_type },
        ].map(({ label, value }) => (
          <div key={label} className="bg-gray-50 rounded-lg p-2.5">
            <div className="text-gray-400 mb-0.5">{label}</div>
            <div className="text-gray-800 font-medium capitalize">{value}</div>
          </div>
        ))}
      </div>

      {/* Badges */}
      <div className="flex flex-wrap gap-2">
        {tx.record_type === 'settlement' && (
          <span className="px-2 py-0.5 bg-violet-100 text-violet-700 rounded text-xs font-medium">Settlement</span>
        )}
        {tx.net_zero_pair_id && (
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 bg-gray-100 text-gray-600 rounded text-xs font-medium">
            Net Zero Pair
            <button
              onClick={() => setConfirmUnpair(true)}
              className="text-blue-600 hover:text-blue-800 font-medium"
              title="Remove the net-zero pairing so both transactions count again"
            >
              Unpair
            </button>
          </span>
        )}
        {(tx.related_sale_id || tx.source === 'csv_import') && (
          <span className="px-2 py-0.5 bg-indigo-100 text-indigo-700 rounded text-xs font-medium">Sale Linked</span>
        )}
      </div>

      {/* Net-zero match: exact opposite-amount lookup (unpaired, eligible rows only) */}
      <NetZeroCandidates tx={tx} />

      <ProfitSaleSection tx={tx} />

      <LinkedRecords kind="transaction" id={tx.id} onNavigate={onClose} />

      {/* Notes */}
      <div>
        <div className="text-xs font-medium text-gray-500 mb-1.5">Notes</div>
        <textarea
          value={notes}
          onChange={e => setNotes(e.target.value)}
          onBlur={() => { if (notes !== (tx.notes ?? '')) notesMutation.mutate(notes) }}
          rows={3}
          placeholder="Add notes…"
          className="w-full border border-gray-200 rounded-lg px-3 py-2 text-sm text-gray-900 resize-none focus:outline-none focus:ring-2 focus:ring-gray-900"
        />
        {notesMutation.isPending && <div className="text-xs text-gray-400 mt-0.5">Saving…</div>}
      </div>

      {/* Receipt */}
      <ReceiptSection transactionId={tx.id} receiptPath={tx.receipt_url} />

      {/* Details (Plaid metadata) */}
      {(() => {
        const channelLabel: Record<string, string> = {
          'online': 'Online',
          'in store': 'In store',
          'other': 'Other',
        }
        const locParts = [
          tx.location_city,
          tx.location_region,
          tx.location_store_number ? `Store #${tx.location_store_number}` : null,
        ].filter(Boolean) as string[]
        const showCurrency = tx.iso_currency_code && tx.iso_currency_code !== 'USD'
        const hasAny = tx.payment_channel || locParts.length > 0 || showCurrency
        if (!hasAny) return null
        return (
          <div className="border-t border-gray-100 pt-3 space-y-2">
            {tx.payment_channel && (
              <div className="text-xs">
                <span className="text-gray-500 mr-2">Channel:</span>
                <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-medium">
                  {channelLabel[tx.payment_channel as string] ?? tx.payment_channel}
                </span>
              </div>
            )}
            {locParts.length > 0 && (
              <div className="text-xs">
                <span className="text-gray-500 mr-2">Location:</span>
                <span className="text-gray-700">{locParts.join(' · ')}</span>
              </div>
            )}
            {showCurrency && (
              <div className="text-xs">
                <span className="text-gray-500 mr-2">Currency:</span>
                <span className="text-gray-700">{tx.iso_currency_code}</span>
              </div>
            )}
          </div>
        )
      })()}

      {/* Plaid raw category */}
      {tx.plaid_category && (
        <div className="text-xs text-gray-400">
          Plaid category:{' '}
          <span className="text-gray-600">
            {tx.plaid_category}
            {tx.plaid_category_detailed && ` / ${tx.plaid_category_detailed}`}
          </span>
          {tx.plaid_category_confidence && (
            <span
              className={`ml-2 text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded ${
                tx.plaid_category_confidence === 'VERY_HIGH' || tx.plaid_category_confidence === 'HIGH'
                  ? 'bg-green-50 text-green-700'
                  : tx.plaid_category_confidence === 'MEDIUM'
                    ? 'bg-amber-50 text-amber-700'
                    : 'bg-gray-100 text-gray-600'
              }`}
            >
              {tx.plaid_category_confidence.replace('_', ' ')}
            </span>
          )}
        </div>
      )}

      {/* Cost of Goods → inventory linking (purchases) or purchase credit (refunds) */}
      {tx.schedule_c_category === 'cost_of_goods' && tx.amount < 0 && (
        <TransactionInventorySection
          transactionId={tx.id}
          transactionTotal={Math.abs(tx.amount)}
          transactionDate={tx.date}
        />
      )}
      {tx.schedule_c_category === 'cost_of_goods' && tx.amount > 0 && !tx.trade_id && (
        <PurchaseCreditSection
          transactionId={tx.id}
          amount={tx.amount}
          pending={!!tx.pending}
          netZeroPaired={!!tx.net_zero_pair_id}
        />
      )}

      <ConfirmDialog
        open={confirmUnpair}
        title="Unpair net-zero?"
        message="Both transactions in this pair will count toward totals again (the charge as an expense, the refund as a credit). Use this when the pair was wrong. Their categories don't change."
        confirmLabel="Unpair"
        loading={unpairMutation.isPending}
        onConfirm={() => unpairMutation.mutate()}
        onCancel={() => setConfirmUnpair(false)}
      />
      <ConfirmDialog
        open={confirmDelete}
        title="Delete transaction?"
        message="It disappears now; you have 10 seconds to undo before it's permanently removed. Any inventory lots linked to it will be unlinked but kept."
        onConfirm={() => { setConfirmDelete(false); onDelete(tx); onClose() }}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  )
}

// ─── Page ─────────────────────────────────────────────────────────────────────

// Stable fallback so useMemo([transactions]) doesn't recompute every render
// while the query is loading (data=undefined → [] creates a new ref each render).
const EMPTY_TRANSACTIONS: Transaction[] = []
/** Rows drawn per page in the list; more load automatically near the bottom. */
const ROW_PAGE = 200

/**
 * Invisible marker under the list: calls `onVisible` once it comes within
 * ~800px of view, so the next page loads before the bottom is reached. The
 * implicit (viewport) root also respects the desktop scroll container's
 * clipping, so it works for both layouts. Re-observing on each `pageKey`
 * fires again immediately if the marker is still in range after a load.
 */
function LoadMoreSentinel({ onVisible, pageKey }: { onVisible: () => void; pageKey: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const cb = useRef(onVisible)
  useEffect(() => { cb.current = onVisible })
  useEffect(() => {
    const el = ref.current
    if (!el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) cb.current()
    }, { rootMargin: '800px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [pageKey])
  return <div ref={ref} aria-hidden className="h-px" />
}

/** Bank hasn't posted it yet: amount/date can still change, and it can disappear. */
function PendingBadge() {
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 mr-1.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-100 text-amber-800 align-middle" title="Pending: the bank hasn't posted this yet. Amount and date can still change.">
      <Clock size={10} /> Pending
    </span>
  )
}

type TxSortField = 'date' | 'amount' | 'merchant' | 'category' | 'account'
/** Desktop column defaults (px). Merchant takes the remaining width. */
const TX_COL_DEFAULTS = { date: 104, category: 210, account: 180, amount: 120 }

export default function ExpensesPage() {
  const [period, setPeriod] = useState<PeriodPreset>('ytd')
  const [search, setSearch] = useState('')
  const [searchParams] = useSearchParams()
  const [catFilter, setCatFilter] = useState<string | null>(() => searchParams.get('cat') || null)
  const [showSaleLinked, setShowSaleLinked] = useState(false)
  const [dirFilter, setDirFilter] = useState<'all' | 'income' | 'expense'>('all')
  const [sourceFilter, setSourceFilter] = useState<'all' | 'plaid' | 'manual'>('all')
  const [accountFilter, setAccountFilter] = useState<string | null>(null)
  // Cost-of-goods purchases vs inventory lots (2026-11-12): flags purchases
  // that have no lot linked, or lots covering less than the charge.
  const [lotFilter, setLotFilter] = useState<'all' | 'unlinked' | 'partial' | 'credit'>('all')
  const [reviewFilter, setReviewFilter] = useState<'all' | 'none' | 'ai_reviewed' | 'owner_reviewed'>('all')
  // Hold only the id, never a snapshot: the detail panel must re-render from
  // freshly-fetched data after a category/notes/field edit, otherwise it keeps
  // showing the values captured when the row was clicked until it's reopened.
  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null)
  // ?tx=<id> deep link (lib/nav.ts) wins over a row click until closed.
  const [deepTxId, clearDeepTx] = useDeepLink('transaction')
  const selectedId = deepTxId ?? localSelectedId
  const setSelectedId = (id: string | null) => { clearDeepTx(); setLocalSelectedId(id) }
  const [ddTxId, setDdTxId] = useState<string | null>(null)
  const [showAddTx, setShowAddTx] = useState(false)
  // Paired net-zero rows are listed by default; the toggle hides them.
  const [showNetZeroRows, setShowNetZeroRows] = useState(true)
  // 'pairs' swaps the table for the Net-zero pairs review list.
  const [view, setView] = useState<'list' | 'pairs'>('list')
  const [openTradeId, setOpenTradeId] = useState<string | null>(null)
  const [showManage, setShowManage] = useState(false)
  const [showCatFilter, setShowCatFilter] = useState(false)
  // Phones only: filter controls collapse behind a "Filters" toggle (md+ always shows them).
  const [showFiltersMobile, setShowFiltersMobile] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  // Last checkbox clicked: the anchor for shift-click range selection.
  const [selectAnchorId, setSelectAnchorId] = useState<string | null>(null)
  const [showBulkCat, setShowBulkCat] = useState(false)
  // Desktop column widths (drag a header edge; double-click resets).
  const { widths: colW, setWidth: setColW } = useColumnWidths('expenses.columns.v1', TX_COL_DEFAULTS)
  const { sortField, sortDir, toggleSort, setSortField, setSortDir } = useSort<TxSortField>('date', 'desc', ['merchant', 'category', 'account'])

  const qc = useQueryClient()

  // Delayed delete (2026-12-24, lib/delayedDelete.ts): Delete hides the row
  // and starts the app-wide Undo bar; the hard delete runs when it expires.
  const delayed = useDelayedDelete()
  const startDelete = useCallback((tx: Transaction) => {
    delayed.schedule({
      kind: 'transaction',
      id: tx.id,
      label: `Deleted ${merchantDisplayName(tx) ?? 'transaction'} (${formatUSD(tx.amount)})`,
      run: async () => {
        await deleteTransaction(tx.id)
        qc.invalidateQueries({ queryKey: ['transactions'] })
        qc.invalidateQueries({ queryKey: ['items'] })
      },
    })
  }, [delayed, qc])
  const { data: customsAll = [] } = useCustomCategories()

  // Allocated lot cost per transaction (inventory_lot_transactions is the
  // source of truth for lot funding). Paged: can exceed the 1000-row cap.
  const { data: lotAlloc } = useQuery({
    // Under 'items' so every lot link/unlink (which invalidates ['items']) refreshes it.
    queryKey: ['items', 'lot-allocations'],
    queryFn: async () => {
      const rows = await fetchAllRows<{
        transaction_id: string
        allocated_amount: number
        returned_quantity: number | null
        // Many-to-one embed: PostgREST returns one object (the generated type says array).
        inventory_lots: unknown
      }>((from, to) => supabase
        .from('inventory_lot_transactions')
        .select('transaction_id, allocated_amount, returned_quantity, inventory_lots(deleted_at, box_opening_id)')
        .order('id').range(from, to))
      const m = new Map<string, number>()
      for (const r of rows) {
        // Only links that still represent inventory count: a deleted lot's link
        // is left behind by deleteLot (it hid charges whose lots were all
        // deleted), and cards from a breakdown mirror their box's link (the box
        // already counts it). A lot closed by a full return still counts.
        const lot = r.inventory_lots as { deleted_at: string | null; box_opening_id: string | null } | null
        if (lot?.box_opening_id) continue
        if (lot?.deleted_at && !(Number(r.returned_quantity ?? 0) > 0)) continue
        m.set(r.transaction_id, (m.get(r.transaction_id) ?? 0) + Number(r.allocated_amount))
      }
      return m
    },
  })

  const updateCategoryMutation = useMutation({
    mutationFn: ({ id, cat }: { id: string; cat: string | null }) => updateCategory(id, cat),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['transactions'] }),
  })

  const bulkReviewMutation = useMutation({
    mutationFn: () => setReviewStatus('transactions', [...selectedIds], 'owner_reviewed'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transactions'] })
      setSelectedIds(new Set())
      setShowBulkCat(false)
    },
  })

  const bulkCatMutation = useMutation({
    // Rows you've marked reviewed are locked: bulk recategorize skips them.
    mutationFn: ({ ids, cat }: { ids: string[]; cat: string | null }) => bulkUpdateCategory(ids, cat),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['transactions'] })
      setSelectedIds(new Set())
      setShowBulkCat(false)
    },
  })

  const range = getPeriodRange(period)

  const { data: transactions = EMPTY_TRANSACTIONS, isLoading } = useQuery({
    queryKey: ['transactions', range.start, range.end],
    queryFn: () => fetchTransactions(range.start, range.end),
  })

  // Resolved against the unfiltered fetch, so recategorizing a row that the
  // active category filter then excludes doesn't yank the panel closed.
  // A deep-linked transaction outside the selected period isn't in the list: fetch it by id.
  const { data: deepTx = null } = useQuery({
    queryKey: ['transactions', 'by-id', deepTxId],
    enabled: !!deepTxId && !transactions.some(t => t.id === deepTxId),
    queryFn: async () => {
      const { data, error } = await supabase.from('transactions').select('*').eq('id', deepTxId!).maybeSingle()
      if (error) throw error
      return (data ?? null) as Transaction | null
    },
  })

  const selected = useMemo(
    () => transactions.find(t => t.id === selectedId) ?? deepTx ?? null,
    [transactions, selectedId, deepTx],
  )

  const accountOptions = useMemo(() => {
    const seen = new Map<string, string>()
    for (const t of transactions) {
      if (t.plaid_account_id && t.account_display && !seen.has(t.plaid_account_id)) {
        seen.set(t.plaid_account_id, t.account_display)
      }
    }
    return [...seen.entries()].map(([id, label]) => ({ id, label }))
  }, [transactions])

  const lotStatus = useMemo(() => {
    const status = new Map<string, 'unlinked' | 'partial' | 'credit'>()
    if (!lotAlloc) return status
    for (const t of transactions) {
      if (t.schedule_c_category !== 'cost_of_goods' || t.net_zero_pair_id || t.trade_id) continue
      // Sale-derived / imported report rows are audit copies (e.g. an eBay
      // Transaction Report "eBay funds purchase" mirrors the manual purchase
      // that carries the lots). They're hidden from the list by default and
      // never count on Schedule C, so they don't belong in these worklists:
      // counting them showed a number the filtered list could never show.
      if (isSaleDerivedTransaction(t)) continue
      if (t.amount > 0) {
        // A Cost of Goods refund not (fully) applied to a purchase as a credit.
        if (Math.round((lotAlloc.get(t.id) ?? 0) * 100) < Math.round(t.amount * 100)) status.set(t.id, 'credit')
        continue
      }
      const alloc = lotAlloc.get(t.id) ?? 0
      if (alloc === 0) status.set(t.id, 'unlinked')
      else if (Math.round(alloc * 100) < Math.round(-t.amount * 100)) status.set(t.id, 'partial')
    }
    return status
  }, [transactions, lotAlloc])
  const lotCounts = useMemo(() => {
    let unlinked = 0, partial = 0, credit = 0
    for (const v of lotStatus.values()) { if (v === 'unlinked') unlinked++; else if (v === 'partial') partial++; else credit++ }
    return { unlinked, partial, credit }
  }, [lotStatus])

  const reviewCounts = useMemo(() => {
    const c = { ai_reviewed: 0, owner_reviewed: 0, none: 0 }
    for (const t of transactions) c[t.review_status ?? 'none']++
    return c
  }, [transactions])

  // Search text per row, rebuilt only when the data changes. Typing filters
  // against a deferred copy of the query, so the input never waits on the list.
  const searchIndex = useMemo(() => buildSearchIndex(transactions, customsAll), [transactions, customsAll])
  const deferredSearch = useDeferredValue(search)
  const searchPending = deferredSearch !== search

  const filtered = useMemo(() => {
    const terms = parseSearchTerms(deferredSearch)
    return transactions.filter(t => {
      // Hidden while its own, its bundle's or its trade's delete counts down.
      if (delayed.isPending('transaction', t.id) || delayed.isPending('bundle', t.related_bundle_id) || delayed.isPending('trade', t.trade_id)) return false
      if (lotFilter !== 'all' && lotStatus.get(t.id) !== lotFilter) return false
      if (reviewFilter !== 'all' && (t.review_status ?? 'none') !== reviewFilter) return false
      if (!showSaleLinked && (t.related_sale_id || t.source === 'csv_import')) return false
      if (!showNetZeroRows && t.net_zero_pair_id) return false
      if (catFilter === UNCATEGORIZED_SENTINEL) {
        if (t.schedule_c_category) return false
      } else if (catFilter) {
        if (t.schedule_c_category !== catFilter) return false
      }
      if (dirFilter === 'income' && t.amount <= 0) return false
      if (dirFilter === 'expense' && t.amount >= 0) return false
      if (sourceFilter === 'plaid' && t.source !== 'plaid') return false
      if (sourceFilter === 'manual' && t.source !== 'manual') return false
      if (accountFilter && t.plaid_account_id !== accountFilter) return false
      return matchesTerms(searchIndex.get(t.id), terms)
    })
  }, [transactions, showSaleLinked, showNetZeroRows, catFilter, dirFilter, sourceFilter, accountFilter, lotFilter, reviewFilter, lotStatus, deferredSearch, searchIndex, delayed])

  // Sorted view of the filtered set. Default (date, desc) matches the
  // server's own `.order('date', { ascending: false })`, so leaving sort
  // untouched looks identical to before this existed.
  // Pending (not yet posted) bank rows always sit on top, then the chosen sort.
  const sorted = useMemo(() => {
    const rows = sortRows(filtered, (t): string | number | null => {
      switch (sortField) {
        case 'date': return t.date
        case 'amount': return t.amount
        case 'merchant': return merchantDisplayName(t)
        case 'category': return t.schedule_c_category ? resolveCategory(t.schedule_c_category, customsAll)?.label ?? t.schedule_c_category : null
        case 'account': return t.account_display || t.platform || null
      }
    }, sortDir)
    return [...rows.filter(t => t.pending), ...rows.filter(t => !t.pending)]
  }, [filtered, sortField, sortDir, customsAll])
  const pendingCount = useMemo(() => filtered.filter(t => t.pending).length, [filtered])


  // Trade-linked transactions have locked categories (edited via the trade),
  // so they're excluded from bulk selection.
  const selectable = useMemo(() => filtered.filter(t => !t.trade_id), [filtered])

  // Clear any selection when the visible set changes, so a bulk action never
  // silently applies to rows the user can no longer see. Render-phase reset
  // (React's "storing info from previous renders" pattern) rather than an effect.
  const filterSig = `${range.start}|${range.end}|${deferredSearch}|${catFilter}|${showSaleLinked}|${showNetZeroRows}|${dirFilter}|${sourceFilter}|${accountFilter}|${lotFilter}|${reviewFilter}`
  const [lastFilterSig, setLastFilterSig] = useState(filterSig)
  // Rows drawn so far (phone list + desktop table each draw these); "Show more" adds a page.
  const [renderLimit, setRenderLimit] = useState(ROW_PAGE)
  const visibleRows = useMemo(() => sorted.slice(0, renderLimit), [sorted, renderLimit])
  if (filterSig !== lastFilterSig) {
    setLastFilterSig(filterSig)
    setSelectedIds(new Set())
    setSelectAnchorId(null)
    setShowBulkCat(false)
    setRenderLimit(ROW_PAGE)
  }

  // Clear accountFilter if selected account has no transactions in the current period.
  const [lastAccountOptions, setLastAccountOptions] = useState(accountOptions)
  if (lastAccountOptions !== accountOptions) {
    setLastAccountOptions(accountOptions)
    if (accountFilter && !accountOptions.some(o => o.id === accountFilter)) {
      setAccountFilter(null)
    }
  }

  useEffect(() => {
    if (!ddTxId) return
    // Ignore scrolling inside the picker's own list.
    const close = (e: Event) => {
      if (e.target instanceof Element && e.target.closest('[data-cat-dd]')) return
      setDdTxId(null)
    }
    document.addEventListener('scroll', close, true)
    return () => document.removeEventListener('scroll', close, true)
  }, [ddTxId])

  const ddTx = ddTxId ? sorted.find(t => t.id === ddTxId) ?? null : null
  const activeFilterCount = [catFilter, dirFilter !== 'all', sourceFilter !== 'all', accountFilter, lotFilter !== 'all', reviewFilter !== 'all', showSaleLinked, !showNetZeroRows].filter(Boolean).length

  const allSelected = selectable.length > 0 && selectable.every(t => selectedIds.has(t.id))
  const someSelected = selectedIds.size > 0

  /** Checkbox click: plain toggle, or with Shift held, apply the clicked row's new state to the whole range since the last click. */
  function toggleRow(id: string, shiftKey = false) {
    const lockedIds = new Set(sorted.filter(t => t.trade_id).map(t => t.id))
    setSelectedIds(prev => selectRange(sorted.map(t => t.id), prev, shiftKey ? selectAnchorId : null, id, rowId => !lockedIds.has(rowId)))
    setSelectAnchorId(id)
  }

  function toggleAll() {
    setSelectedIds(allSelected ? new Set() : new Set(selectable.map(t => t.id)))
  }

  // Plain totals of the rows in view (every filter applies, nothing else is
  // excluded): money in = all positive rows, money out = all negative rows.
  // Settlement deposits used to be left out of "in", which read $0.00 for a
  // view of deposits. Schedule C totals live on the Dashboard, not here.
  const income = filtered.filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0)
  const expenses = filtered.filter(t => t.amount < 0).reduce((s, t) => s + Math.abs(t.amount), 0)
  const uncategorized = transactions.filter(t =>
    !t.schedule_c_category &&
    t.record_type !== 'settlement' &&
    !t.related_sale_id &&
    t.source !== 'csv_import'
  ).length

  function openDropdown(txId: string, e: React.MouseEvent) {
    e.stopPropagation()
    const rect = (e.target as HTMLElement).getBoundingClientRect()
    // Dropdown is w-64 (256px) × max-h-72 (288px). Clamp into the viewport so it
    // never spills off the right edge on phones, and open upward near the bottom.
    const DD_W = 256, DD_H = 288, GAP = 8
    const left = Math.max(GAP, Math.min(rect.left, window.innerWidth - DD_W - GAP))
    const top = rect.bottom + 4 + DD_H > window.innerHeight
      ? Math.max(GAP, rect.top - 4 - DD_H)
      : rect.bottom + 4
    document.documentElement.style.setProperty('--dd-top', `${top + window.scrollY}px`)
    document.documentElement.style.setProperty('--dd-left', `${left}px`)
    setDdTxId(txId === ddTxId ? null : txId)
  }

  return (
    <div className="flex md:h-full">
      {/* Main content */}
      <div className="relative flex-1 min-w-0 flex flex-col md:overflow-hidden">
        <div className="p-4 md:p-6 border-b border-gray-200 bg-white space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h1 className="text-lg font-semibold text-gray-900">Expenses</h1>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-500">
              {uncategorized > 0 && (
                <button
                  type="button"
                  onClick={() => setCatFilter(UNCATEGORIZED_SENTINEL)}
                  className="bg-amber-100 text-amber-700 px-2 py-0.5 rounded-full text-xs font-medium hover:bg-amber-200 transition-colors cursor-pointer whitespace-nowrap"
                >
                  {uncategorized} uncategorized
                </button>
              )}
              <span className="text-green-600 font-medium tabular-nums whitespace-nowrap">{formatUSD(income)} in</span>
              <span className="text-red-500 font-medium tabular-nums whitespace-nowrap">{formatUSD(expenses)} out</span>
              <button
                onClick={() => setShowAddTx(true)}
                className="flex items-center justify-center gap-1.5 bg-gray-900 text-white px-3 py-1.5 rounded-lg text-xs font-medium hover:bg-gray-700 transition-colors whitespace-nowrap"
              >
                <Plus size={13} /> Add
              </button>
            </div>
          </div>
          {/* Layer 1: dates */}
          <PeriodPicker value={period} onChange={setPeriod} />
          {/* Layer 2: search (+ the phone-only Filters toggle) */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Search amount, merchant, category, notes…"
                className="w-full pl-8 pr-3 py-1.5 border border-gray-200 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-gray-900"
              />
            </div>
            {/* Phones: filters collapse behind this toggle. */}
            <button
              type="button"
              onClick={() => setShowFiltersMobile(v => !v)}
              aria-expanded={showFiltersMobile}
              className={`md:hidden shrink-0 flex items-center justify-center gap-1.5 border rounded-lg px-3 py-1.5 text-sm font-medium ${
                showFiltersMobile || activeFilterCount > 0 ? 'border-gray-900 text-gray-900' : 'border-gray-200 text-gray-600'
              }`}
            >
              <Filter size={14} /> Filters{activeFilterCount > 0 && ` (${activeFilterCount})`}
              <ChevronDown size={14} className={`transition-transform ${showFiltersMobile ? 'rotate-180' : ''}`} />
            </button>
          </div>
          {/* Layer 3: everything else */}
          <div className={`${showFiltersMobile ? 'grid' : 'hidden'} grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center`}>
            <div className="relative min-w-0 col-span-2 md:col-span-1">
              <button
                type="button"
                onClick={() => setShowCatFilter(s => !s)}
                className="w-full border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-gray-700 bg-white flex items-center gap-1 md:min-w-[10rem]"
              >
                <span className="truncate">
                  {catFilter === UNCATEGORIZED_SENTINEL
                    ? 'Uncategorized'
                    : catFilter
                      ? (resolveCategory(catFilter, customsAll)?.label ?? catFilter)
                      : 'All categories'}
                </span>
                <ChevronDown size={12} className="ml-auto text-gray-400 shrink-0" />
              </button>
              {showCatFilter && (
                <div className="absolute left-0 top-full mt-1 z-50">
                  <CategoryDropdown
                    current={catFilter}
                    onSelect={(v) => { setCatFilter(v); setShowCatFilter(false) }}
                    onManage={() => { setShowCatFilter(false); setShowManage(true) }}
                    showUncategorized
                  />
                </div>
              )}
            </div>
            <select
              value={dirFilter}
              onChange={e => setDirFilter(e.target.value as 'all' | 'income' | 'expense')}
              className="min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-gray-700 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900"
            >
              <option value="all">All directions</option>
              <option value="income">Income</option>
              <option value="expense">Expense</option>
            </select>
            <select
              value={sourceFilter}
              onChange={e => setSourceFilter(e.target.value as 'all' | 'plaid' | 'manual')}
              className="min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-gray-700 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900"
            >
              <option value="all">All sources</option>
              <option value="plaid">Bank (Plaid)</option>
              <option value="manual">Manual</option>
            </select>
            <select
              value={accountFilter ?? ''}
              onChange={e => setAccountFilter(e.target.value || null)}
              disabled={isLoading}
              className="min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-gray-700 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900 disabled:opacity-50"
            >
              <option value="">All accounts</option>
              {accountOptions.map(({ id, label }) => (
                <option key={id} value={id}>{label}</option>
              ))}
            </select>
            <select
              value={lotFilter}
              onChange={e => setLotFilter(e.target.value as 'all' | 'unlinked' | 'partial' | 'credit')}
              disabled={!lotAlloc}
              aria-label="Inventory lots"
              className="min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-gray-700 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900 disabled:opacity-50"
            >
              <option value="all">All inventory</option>
              <option value="unlinked">Cost of goods without lots ({lotCounts.unlinked})</option>
              <option value="partial">Cost of goods partly linked ({lotCounts.partial})</option>
              <option value="credit">Refunds not applied to a purchase ({lotCounts.credit})</option>
            </select>
            <select
              value={reviewFilter}
              onChange={e => setReviewFilter(e.target.value as 'all' | 'none' | 'ai_reviewed' | 'owner_reviewed')}
              aria-label="Review"
              className="min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-gray-700 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900"
            >
              <option value="all">Any review</option>
              <option value="ai_reviewed">AI reviewed ({reviewCounts.ai_reviewed})</option>
              <option value="owner_reviewed">Reviewed by me ({reviewCounts.owner_reviewed})</option>
              <option value="none">Not reviewed ({reviewCounts.none})</option>
            </select>
            {/* Phones have no sortable column headers — sort lives here instead. */}
            <select
              value={`${sortField}:${sortDir}`}
              onChange={e => {
                const [f, d] = e.target.value.split(':') as [TxSortField, 'asc' | 'desc']
                setSortField(f); setSortDir(d)
              }}
              aria-label="Sort"
              className="md:hidden min-w-0 border border-gray-200 rounded-lg px-2 py-1.5 text-sm text-gray-700 bg-white focus:outline-none focus:ring-2 focus:ring-gray-900"
            >
              <option value="date:desc">Newest first</option>
              <option value="date:asc">Oldest first</option>
              <option value="amount:desc">Amount: high → low</option>
              <option value="amount:asc">Amount: low → high</option>
              <option value="merchant:asc">Merchant A–Z</option>
              <option value="merchant:desc">Merchant Z–A</option>
              <option value="category:asc">Category A–Z</option>
              <option value="account:asc">Account A–Z</option>
            </select>
            <button
              onClick={() => setShowSaleLinked(!showSaleLinked)}
              className={`flex items-center justify-center gap-1.5 border rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                showSaleLinked ? 'bg-indigo-50 border-indigo-300 text-indigo-700' : 'border-gray-200 text-gray-600 hover:border-gray-400'
              }`}
            >
              <Filter size={12} /> Sale rows
            </button>
            <button
              onClick={() => setShowNetZeroRows(v => !v)}
              aria-pressed={showNetZeroRows}
              title={showNetZeroRows ? 'Net-zero paired rows are listed: click to hide them' : 'Net-zero paired rows are hidden: click to show them'}
              className={`flex items-center justify-center gap-1.5 border rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap transition-colors ${
                showNetZeroRows ? 'bg-gray-100 border-gray-300 text-gray-700' : 'border-gray-200 text-gray-400 line-through hover:border-gray-400'
              }`}
            >
              <Scale size={12} /> Net-zero rows
            </button>
            {/* View switch: the transaction table, or the list of net-zero pairs */}
            <div className="col-span-2 md:ml-auto inline-flex rounded-lg border border-gray-200 p-0.5 text-xs font-medium">
              {([['list', 'Transactions'], ['pairs', 'Net-zero pairs']] as const).map(([v, label]) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setView(v)}
                  className={`flex-1 px-3 py-1 rounded-md whitespace-nowrap transition-colors ${view === v ? 'bg-gray-900 text-white' : 'text-gray-600 hover:text-gray-900'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Table (or the net-zero pairs review list) */}
        <div className={`md:flex-1 md:overflow-y-auto transition-opacity ${searchPending ? 'opacity-60' : ''}`} onClick={() => setDdTxId(null)}>
          {view === 'pairs' ? (
            <NetZeroPairsView start={range.start} end={range.end} search={deferredSearch} onOpen={id => setSelectedId(id)} />
          ) : isLoading ? (
            <div className="p-8 text-center text-gray-400 text-sm">Loading transactions…</div>
          ) : filtered.length === 0 ? (
            <div className="p-8 text-center text-gray-400 text-sm">No transactions found.</div>
          ) : (
            <>
            {/* Phones: dense two-line rows (~56px) so ~10 fit on screen.
                Line 1: merchant · amount. Line 2: category badge (tap → picker),
                short date, account. Notes/non-cash/settlement live in the detail
                panel; checkbox stays for bulk categorize. */}
            <ul className="md:hidden divide-y divide-gray-100 bg-white">
              {visibleRows.map(tx => {
                const isExpense = tx.amount < 0
                return (
                  <li
                    key={tx.id}
                    className={`flex items-center gap-2.5 pl-3 pr-4 py-2 active:bg-gray-50 ${selected?.id === tx.id ? 'bg-blue-50' : selectedIds.has(tx.id) ? 'bg-gray-50' : ''}`}
                    onClick={() => setSelectedId(tx.id)}
                  >
                    <label className="-my-2 py-2 pl-1 pr-0.5 shrink-0 self-stretch flex items-center" onClick={e => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedIds.has(tx.id)}
                        onChange={() => {}}
                        onClick={e => toggleRow(tx.id, e.shiftKey)}
                        disabled={!!tx.trade_id}
                        aria-label="Select transaction"
                        className="w-4 h-4 accent-gray-900 disabled:opacity-40"
                      />
                    </label>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <div className="min-w-0 flex-1 text-sm font-medium text-gray-900 truncate">
                          {tx.pending && <PendingBadge />}
                          {merchantDisplayName(tx) || <span className="text-gray-400">—</span>}
                        </div>
                        <div className={`shrink-0 text-sm font-semibold tabular-nums ${isExpense ? 'text-red-500' : 'text-green-600'}`}>
                          {isExpense ? '-' : '+'}{formatUSD(Math.abs(tx.amount))}
                        </div>
                      </div>
                      <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-gray-500 min-w-0">
                        <span className="shrink-0" onClick={e => e.stopPropagation()}>
                          <CategoryBadge
                            size="xs"
                            value={tx.schedule_c_category}
                            onClick={tx.trade_id || tx.review_status === 'owner_reviewed' ? undefined : e => openDropdown(tx.id, e)}
                          />
                        </span>
                        <ReviewBadge status={tx.review_status} compact />
                        <span className="shrink-0 tabular-nums">{formatShortDate(tx.date)}</span>
                        <span className="truncate">· {tx.account_display || tx.platform || '—'}</span>
                      </div>
                    </div>
                  </li>
                )
              })}
            </ul>
            {/* One floating category picker for the mobile list (desktop renders its own per row). */}
            {ddTx && !ddTx.trade_id && (
              <div
                data-cat-dd
                className="md:hidden fixed z-50"
                style={{ top: 'var(--dd-top)', left: 'var(--dd-left)' }}
                onMouseDown={e => e.preventDefault()}
                onClick={e => e.stopPropagation()}
              >
                <CategoryDropdown
                  current={ddTx.schedule_c_category}
                  onSelect={(v) => {
                    updateCategoryMutation.mutate({ id: ddTx.id, cat: v })
                    setDdTxId(null)
                  }}
                  onManage={() => { setDdTxId(null); setShowManage(true) }}
                />
              </div>
            )}

            <table className="hidden md:table w-full table-fixed text-sm">
              <thead className="sticky top-0 bg-gray-50 border-b border-gray-200 z-10">
                <tr>
                  <th className="px-4 py-2.5" style={{ width: 44 }}>
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      disabled={selectable.length === 0}
                      title="Select all (or shift-click rows to select a range)"
                      className="align-middle accent-gray-900 disabled:opacity-40"
                    />
                  </th>
                  <SortableTh field="date" label="Date" style={{ width: colW.date }} sortField={sortField} sortDir={sortDir} onSort={toggleSort}>
                    <ColResizeHandle width={colW.date} onResize={w => setColW('date', w)} onReset={() => setColW('date', null)} />
                  </SortableTh>
                  <SortableTh field="merchant" label={pendingCount ? `Merchant / Notes · ${pendingCount} pending` : 'Merchant / Notes'} sortField={sortField} sortDir={sortDir} onSort={toggleSort} />
                  <SortableTh field="category" label="Category" style={{ width: colW.category }} sortField={sortField} sortDir={sortDir} onSort={toggleSort}>
                    <ColResizeHandle width={colW.category} onResize={w => setColW('category', w)} onReset={() => setColW('category', null)} />
                  </SortableTh>
                  <SortableTh field="account" label="Account" style={{ width: colW.account }} sortField={sortField} sortDir={sortDir} onSort={toggleSort}>
                    <ColResizeHandle width={colW.account} onResize={w => setColW('account', w)} onReset={() => setColW('account', null)} />
                  </SortableTh>
                  <SortableTh field="amount" label="Amount" align="right" style={{ width: colW.amount }} sortField={sortField} sortDir={sortDir} onSort={toggleSort}>
                    <ColResizeHandle width={colW.amount} onResize={w => setColW('amount', w)} onReset={() => setColW('amount', null)} />
                  </SortableTh>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map(tx => {
                  const isExpense = tx.amount < 0
                  const isSettlement = tx.record_type === 'settlement'
                  return (
                    <tr
                      key={tx.id}
                      className={`data-row border-b border-gray-100 ${selected?.id === tx.id ? 'selected' : ''} ${selectedIds.has(tx.id) ? 'bg-gray-50' : ''}`}
                      onClick={() => setSelectedId(tx.id)}
                    >
                      <td className="px-4 py-2.5" onClick={e => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          checked={selectedIds.has(tx.id)}
                          onChange={() => {}}
                          onClick={e => toggleRow(tx.id, e.shiftKey)}
                          onMouseDown={e => { if (e.shiftKey) e.preventDefault() /* no text selection on shift-click */ }}
                          disabled={!!tx.trade_id}
                          title={tx.trade_id ? 'Locked — part of a trade' : undefined}
                          className="align-middle accent-gray-900 disabled:opacity-40 disabled:cursor-not-allowed"
                        />
                      </td>
                      <td className="px-4 py-2.5 text-xs text-gray-500 whitespace-nowrap truncate">{tx.date}</td>
                      <td className="px-4 py-2.5 min-w-0">
                        <div className="flex items-center gap-1.5 font-medium text-gray-900 text-sm min-w-0">
                          {tx.pending && <PendingBadge />}
                          <span className="truncate" title={merchantDisplayName(tx) ?? undefined}>
                            {merchantDisplayName(tx) || <span className="text-gray-400">—</span>}
                          </span>
                          {tx.is_non_cash && (
                            <span className="inline-block px-1.5 py-0.5 text-[10px] font-medium bg-gray-200 text-gray-700 rounded shrink-0">
                              non-cash
                            </span>
                          )}
                        </div>
                        {tx.notes && (
                          <div className="text-xs text-gray-400 truncate" title={tx.notes}>{tx.notes}</div>
                        )}
                        {isSettlement && (
                          <span className="text-xs text-violet-600 font-medium">Settlement</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 overflow-hidden" onClick={e => e.stopPropagation()}>
                        <span className="inline-flex items-center gap-1 max-w-full">
                          <CategoryBadge
                            value={tx.schedule_c_category}
                            onClick={tx.trade_id || tx.review_status === 'owner_reviewed' ? undefined : e => openDropdown(tx.id, e)}
                          />
                          <ReviewBadge status={tx.review_status} compact />
                        </span>
                        {!tx.trade_id && ddTxId === tx.id && (
                          <div
                            data-cat-dd
                            className="hidden md:block fixed z-50"
                            style={{ top: 'var(--dd-top)', left: 'var(--dd-left)' }}
                            onMouseDown={e => e.preventDefault()}
                          >
                            <CategoryDropdown
                              current={tx.schedule_c_category}
                              onSelect={(v) => {
                                updateCategoryMutation.mutate({ id: tx.id, cat: v })
                                setDdTxId(null)
                              }}
                              onManage={() => { setDdTxId(null); setShowManage(true) }}
                            />
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-gray-500 truncate" title={tx.account_display || tx.platform || undefined}>
                        {tx.account_display || tx.platform || '—'}
                      </td>
                      <td className={`px-4 py-2.5 text-sm font-medium tabular-nums text-right truncate ${
                        isExpense ? 'text-red-500' : 'text-green-600'
                      }`}>
                        {isExpense ? '-' : '+'}{formatUSD(Math.abs(tx.amount))}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {sorted.length > visibleRows.length && (
              <div className="p-3 text-center">
                <LoadMoreSentinel pageKey={renderLimit} onVisible={() => setRenderLimit(n => n + ROW_PAGE)} />
                <button
                  type="button"
                  onClick={() => setRenderLimit(n => n + ROW_PAGE)}
                  className="px-4 py-1.5 rounded-lg border border-gray-200 text-xs font-medium text-gray-600 hover:border-gray-400"
                >
                  Loading more… ({sorted.length - visibleRows.length} left) · load now
                </button>
              </div>
            )}
            </>
          )}
        </div>

        <div className="px-4 py-2 border-t border-gray-200 bg-white text-xs text-gray-400">
          {view === 'pairs' ? 'Net-zero pairs' : `${filtered.length} transactions${visibleRows.length < sorted.length ? ` · showing ${visibleRows.length}` : ''}`}
        </div>

        {/* Bulk action bar */}
        {someSelected && (
          <div className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:absolute md:bottom-6 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100%-1.5rem)]">
            <div className="flex items-center gap-3 bg-gray-900 text-white rounded-full shadow-xl pl-4 pr-2 py-2">
              <span className="text-sm font-medium whitespace-nowrap">{selectedIds.size} selected</span>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setShowBulkCat(s => !s)}
                  disabled={bulkCatMutation.isPending}
                  className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 rounded-full px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50"
                >
                  <Tag size={13} /> {bulkCatMutation.isPending ? 'Applying…' : 'Set category'}
                  <ChevronDown size={13} />
                </button>
                {showBulkCat && (
                  <div className="absolute bottom-full right-0 mb-2">
                    <CategoryDropdown
                      onSelect={(v) => bulkCatMutation.mutate({
                        ids: transactions.filter(t => selectedIds.has(t.id) && t.review_status !== 'owner_reviewed').map(t => t.id),
                        cat: v,
                      })}
                      onManage={() => { setShowBulkCat(false); setShowManage(true) }}
                    />
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => bulkReviewMutation.mutate()}
                disabled={bulkReviewMutation.isPending}
                title="Mark the selected transactions reviewed by me (locks them)"
                className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 rounded-full px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 whitespace-nowrap"
              >
                <Lock size={13} /> {bulkReviewMutation.isPending ? 'Saving…' : 'Mark reviewed'}
              </button>
              <button
                type="button"
                onClick={() => { setSelectedIds(new Set()); setShowBulkCat(false) }}
                title="Clear selection"
                className="text-gray-400 hover:text-white p-1.5 rounded-full hover:bg-white/10 transition-colors"
              >
                <X size={15} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Detail panel */}
      <SlideOver
        open={!!selected}
        onClose={() => setSelectedId(null)}
        title="Transaction Detail"
      >
        {selected && (
          <TransactionDetail
            key={selected.id}
            tx={selected}
            onClose={() => setSelectedId(null)}
            onOpenTrade={(id) => setOpenTradeId(id)}
            onManage={() => setShowManage(true)}
            onDelete={startDelete}
          />
        )}
      </SlideOver>


      <AddTransactionModal open={showAddTx} onClose={() => setShowAddTx(false)} />
      <TradeDetailSlideOver tradeId={openTradeId} onClose={() => setOpenTradeId(null)} />
      <ManageCategoriesModal open={showManage} onClose={() => setShowManage(false)} />
    </div>
  )
}
