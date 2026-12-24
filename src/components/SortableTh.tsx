import type { CSSProperties, ReactNode } from 'react'
import { ArrowUp, ArrowDown } from 'lucide-react'

import type { SortDir } from '../lib/sortRows'

/**
 * Click-to-sort column header, shared by the Sales, Expenses and Inventory
 * tables. Clicking the active column flips the direction; clicking another
 * column sorts by it (text A→Z first, numbers and dates high→low first).
 */
export function SortableTh<F extends string>({ field, label, className = '', align = 'left', compact = false, sortField, sortDir, onSort, style, children }: {
  field: F
  label: string
  className?: string
  /** Narrower horizontal padding (px-3) for dense tables. */
  compact?: boolean
  align?: 'left' | 'right' | 'center'
  sortField: F
  sortDir: SortDir
  onSort: (field: F) => void
  /** Fixed width etc. (resizable tables). */
  style?: CSSProperties
  /** Extra content, e.g. a ColResizeHandle. */
  children?: ReactNode
}) {
  const active = sortField === field
  const Icon = sortDir === 'asc' ? ArrowUp : ArrowDown
  const alignCls = align === 'right' ? 'text-right' : align === 'center' ? 'text-center' : 'text-left'
  return (
    <th style={style} className={`relative ${compact ? 'px-3' : 'px-4'} py-2.5 text-xs font-medium text-gray-500 ${alignCls} ${className}`} aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button
        type="button"
        onClick={() => onSort(field)}
        className={`inline-flex items-center gap-1 hover:text-gray-900 transition-colors ${active ? 'text-gray-900' : ''} ${align === 'right' ? 'flex-row-reverse' : ''}`}
      >
        {label}
        {active && <Icon size={11} />}
      </button>
      {children}
    </th>
  )
}
