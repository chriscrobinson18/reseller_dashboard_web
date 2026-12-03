import { ArrowUp, ArrowDown } from 'lucide-react'

import type { SortDir } from '../lib/sortRows'

/**
 * Click-to-sort column header, shared by the Sales, Expenses and Inventory
 * tables. Clicking the active column flips the direction; clicking another
 * column sorts by it (text A→Z first, numbers and dates high→low first).
 */
export function SortableTh<F extends string>({ field, label, className = '', align = 'left', compact = false, sortField, sortDir, onSort }: {
  field: F
  label: string
  className?: string
  /** Narrower horizontal padding (px-3) for dense tables. */
  compact?: boolean
  align?: 'left' | 'right' | 'center'
  sortField: F
  sortDir: SortDir
  onSort: (field: F) => void
}) {
  const active = sortField === field
  const Icon = sortDir === 'asc' ? ArrowUp : ArrowDown
  const alignCls = align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'
  return (
    <th className={`${compact ? 'px-3' : 'px-4'} py-2.5 text-xs font-medium text-gray-500 ${alignCls} ${className}`} aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button
        type="button"
        onClick={() => onSort(field)}
        className={`inline-flex items-center gap-1 hover:text-gray-900 transition-colors ${active ? 'text-gray-900' : ''} ${align === 'right' ? 'flex-row-reverse' : ''}`}
      >
        {label}
        {active && <Icon size={11} />}
      </button>
    </th>
  )
}
