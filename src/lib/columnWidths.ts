import { useCallback, useState } from 'react'

/**
 * Desktop column widths (px) for a resizable table, remembered per browser
 * (localStorage: a per-viewer convenience; any storage failure just falls
 * back to the defaults). Columns left out of `defaults` size themselves.
 */
export function useColumnWidths<K extends string>(storageKey: string, defaults: Record<K, number>) {
  const [widths, setWidths] = useState<Record<K, number>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null') as Partial<Record<K, number>> | null
      return { ...defaults, ...(saved ?? {}) }
    } catch {
      return { ...defaults }
    }
  })
  const setWidth = useCallback((key: K, px: number | null) => {
    setWidths(prev => {
      const next = { ...prev, [key]: px === null ? defaults[key] : Math.round(Math.min(800, Math.max(56, px))) }
      try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* storage unavailable: keep in memory */ }
      return next
    })
  }, [storageKey, defaults])
  return { widths, setWidth }
}
