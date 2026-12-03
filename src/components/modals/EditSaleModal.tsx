import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import Modal, { Field, inputCls, ModalActions } from '../Modal'
import { updateSale } from '../../lib/mutations'
import { formatUSD, saleDisplayName } from '../../lib/utils'
import { SPLIT_PAYMENT, validatePaymentSplits, parseSplitRows, splitRowsFrom, type SplitRow } from '../../lib/paymentMethods'
import { PaymentMethodSelect, SplitPaymentEditor } from '../PaymentMethodInput'
import type { Sale } from '../../lib/types'
import { SALE_PLATFORMS } from '../../lib/salePlatforms'

const PLATFORMS = SALE_PLATFORMS

interface Props {
  open: boolean
  onClose: () => void
  sale: Sale
}

export default function EditSaleModal({ open, onClose, sale }: Props) {
  const qc = useQueryClient()
  const isBundleLine = !!sale.bundle_id
  // The name the sale shows without a rename (linked item, else listing title).
  const originalName = saleDisplayName({ ...sale, custom_name: null }) ?? ''
  const [name, setName] = useState(saleDisplayName(sale) ?? '')
  const [platform, setPlatform] = useState(sale.platform ?? 'ebay')
  const [quantity, setQuantity] = useState(String(sale.quantity))
  const [salePrice, setSalePrice] = useState(String(sale.sale_price))
  const [soldAt, setSoldAt] = useState(sale.sold_at.slice(0, 10))
  const [orderId, setOrderId] = useState(sale.external_order_id ?? '')
  const [paymentMethod, setPaymentMethod] = useState(sale.payment_method ?? '')
  const [splitRows, setSplitRows] = useState<SplitRow[]>(() => splitRowsFrom(sale.payments))
  const isSplit = !isBundleLine && paymentMethod === SPLIT_PAYMENT
  const [fees, setFees] = useState(sale.fees ? String(sale.fees) : '')
  const [shipping, setShipping] = useState(sale.shipping_cost != null ? String(sale.shipping_cost) : '')
  const [error, setError] = useState<string | null>(null)

  // Only a real change writes custom_name: blank or the original name clears it.
  const trimmedName = name.trim()
  const customName = !trimmedName || trimmedName === originalName ? null : trimmedName
  const nameChanged = customName !== (sale.custom_name?.trim() || null)

  const mutation = useMutation({
    mutationFn: () => updateSale({
      id: sale.id,
      ...(nameChanged ? { customName } : {}),
      source: sale.source,
      platform,
      quantity: parseInt(quantity, 10),
      salePrice: parseFloat(salePrice),
      soldAt,
      externalOrderId: orderId.trim() || null,
      fees: fees ? parseFloat(fees) : null,
      shippingCost: shipping ? parseFloat(shipping) : null,
      // Bundle lines don't edit payment here — it's order-level (see updateSale).
      ...(isBundleLine ? {} : {
        paymentMethod: paymentMethod || null,
        // null clears an old split; undefined leaves the column untouched.
        payments: isSplit ? parseSplitRows(splitRows) : sale.payments ? null : undefined,
      }),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['sales'] })
      qc.invalidateQueries({ queryKey: ['transactions'] })
      onClose()
    },
    onError: (e: Error) => setError(e.message),
  })

  function submit(e: FormEvent) {
    e.preventDefault()
    setError(null)
    const q = parseInt(quantity, 10)
    const p = parseFloat(salePrice)
    if (!q || q <= 0) { setError('Quantity must be greater than 0'); return }
    if (isNaN(p) || p < 0) { setError('Enter a valid sale price'); return }
    if (isSplit) {
      const splitErr = validatePaymentSplits(parseSplitRows(splitRows), p)
      if (splitErr) { setError(splitErr); return }
    }
    mutation.mutate()
  }

  const netPayout = (parseFloat(salePrice) || 0) - (parseFloat(fees) || 0) - (parseFloat(shipping) || 0)

  return (
    <Modal open={open} onClose={onClose} title="Edit Sale" width="max-w-lg">
      <form onSubmit={submit}>
        {isBundleLine ? (
          <p className="text-xs text-gray-400 mb-3">
            Part of a bundle — date, platform, fees and shipping are edited from the bundle (Open bundle, above).
          </p>
        ) : sale.source === 'manual' && (
          <p className="text-xs text-gray-400 mb-3">
            Linked payout / fee / shipping transactions will be updated to match.
          </p>
        )}
        <Field
          label="Name"
          hint={customName ? `Original: ${originalName || '—'} (clear the field to go back)` : 'Rename how this sale shows in the app. Imports never change it.'}
        >
          <input value={name} onChange={e => setName(e.target.value)} placeholder={originalName} className={inputCls} />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          {!isBundleLine && (
            <>
              <Field label="Platform">
                <select value={platform} onChange={e => setPlatform(e.target.value)} className={inputCls + ' capitalize bg-white'}>
                  {PLATFORMS.map(p => <option key={p} value={p} className="capitalize">{p}</option>)}
                </select>
              </Field>
              <Field label="Payment Method" hint={platform === 'manual' ? 'How you were paid' : 'Optional'}>
                <PaymentMethodSelect value={paymentMethod} onChange={setPaymentMethod} />
              </Field>
              <Field label="Sale Date">
                <input type="date" value={soldAt} onChange={e => setSoldAt(e.target.value)} className={inputCls} />
              </Field>
            </>
          )}
          <Field label="Quantity">
            <input type="number" min="1" value={quantity} onChange={e => setQuantity(e.target.value)} className={inputCls} />
          </Field>
          <Field label="Sale Price">
            <input type="number" step="0.01" min="0" value={salePrice} onChange={e => setSalePrice(e.target.value)} className={inputCls} />
          </Field>
          {!isBundleLine && (
            <>
              <Field label="Platform Fees">
                <input type="number" step="0.01" min="0" value={fees} onChange={e => setFees(e.target.value)} className={inputCls} placeholder="0.00" />
              </Field>
              <Field label="Shipping Cost">
                <input type="number" step="0.01" min="0" value={shipping} onChange={e => setShipping(e.target.value)} className={inputCls} placeholder="0.00" />
              </Field>
            </>
          )}
        </div>
        {isSplit && (
          <SplitPaymentEditor rows={splitRows} onChange={setSplitRows} total={parseFloat(salePrice) || 0} />
        )}
        {!isBundleLine && (
          <Field label="Order ID" hint="Optional">
            <input value={orderId} onChange={e => setOrderId(e.target.value)} className={inputCls} />
          </Field>
        )}

        {!isBundleLine && (
          <div className="bg-gray-50 rounded-lg px-3 py-2 text-xs text-gray-600 flex justify-between">
            <span>Net payout after fees &amp; shipping</span>
            <span className="font-semibold text-gray-900">{formatUSD(netPayout)}</span>
          </div>
        )}

        {error && <div className="text-xs text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2 mt-2">{error}</div>}
        <ModalActions onCancel={onClose} submitLabel="Save Changes" loading={mutation.isPending} />
      </form>
    </Modal>
  )
}
