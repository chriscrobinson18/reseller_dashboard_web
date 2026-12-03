import { useState } from 'react'

export type SortDir = 'asc' | 'desc'
export type SortValue = string | number | null | undefined

/**
 * Sort state for a table. `textFields` start ascending (A→Z) when first
 * clicked; every other field starts descending (newest / largest first).
 */
export function useSort<F extends string>(initialField: F, initialDir: SortDir, textFields: readonly F[] = []) {
  const [sortField, setSortField] = useState<F>(initialField)
  const [sortDir, setSortDir] = useState<SortDir>(initialDir)
  function toggleSort(field: F) {
    if (field === sortField) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortField(field); setSortDir(textFields.includes(field) ? 'asc' : 'desc') }
  }
  return { sortField, sortDir, toggleSort, setSortField, setSortDir }
}

/**
 * Stable sort by one key: strings compare naturally ("Box 2" before
 * "Box 10", case-insensitive), numbers numerically, empty values always last.
 * Ties keep the incoming order, so the default view is unchanged.
 */
export function sortRows<T>(rows: T[], key: (row: T) => SortValue, dir: SortDir): T[] {
  const sign = dir === 'asc' ? 1 : -1
  return rows
    .map((row, i) => ({ row, i, v: key(row) }))
    .sort((a, b) => {
      const aEmpty = a.v === null || a.v === undefined || a.v === ''
      const bEmpty = b.v === null || b.v === undefined || b.v === ''
      if (aEmpty || bEmpty) return aEmpty && bEmpty ? a.i - b.i : aEmpty ? 1 : -1
      const cmp = typeof a.v === 'number' && typeof b.v === 'number'
        ? a.v - b.v
        : String(a.v).localeCompare(String(b.v), undefined, { numeric: true, sensitivity: 'base' })
      return cmp !== 0 ? cmp * sign : a.i - b.i
    })
    .map(x => x.row)
}
