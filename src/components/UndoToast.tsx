import { useEffect, useState } from 'react'
import { RotateCcw, X } from 'lucide-react'

/**
 * Short-lived "Deleted · Undo" bar for hard deletes (2026-12-24). Shows for
 * `seconds`, then calls onExpire. Undo calls onUndo (which should restore and
 * then clear the toast); a failure is shown in place so it can be retried
 * before the timer runs out. Give it a new `key` per delete so the timer
 * restarts.
 */
export default function UndoToast({ message, seconds = 10, onUndo, onExpire }: {
  message: string
  seconds?: number
  onUndo: () => Promise<void>
  onExpire: () => void
}) {
  const [left, setLeft] = useState(seconds)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (busy) return
    if (left <= 0) { onExpire(); return }
    const t = setTimeout(() => setLeft(s => s - 1), 1000)
    return () => clearTimeout(t)
  }, [left, busy, onExpire])

  async function undo() {
    setBusy(true)
    setError(null)
    try {
      await onUndo()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-x-0 bottom-4 z-[70] flex justify-center px-4 pointer-events-none" role="status" aria-live="polite">
      <div className="pointer-events-auto flex max-w-md items-center gap-3 rounded-xl bg-gray-900 px-4 py-2.5 text-sm text-white shadow-lg">
        <span className="min-w-0 truncate">{error ? `Undo failed: ${error}` : message}</span>
        <button
          type="button"
          onClick={undo}
          disabled={busy}
          className="inline-flex shrink-0 items-center gap-1 rounded-md bg-white/15 px-2.5 py-1 font-medium hover:bg-white/25 disabled:opacity-50"
        >
          <RotateCcw size={13} /> {busy ? 'Restoring…' : `Undo (${left}s)`}
        </button>
        <button type="button" onClick={onExpire} disabled={busy} aria-label="Dismiss" className="shrink-0 text-white/60 hover:text-white disabled:opacity-50">
          <X size={14} />
        </button>
      </div>
    </div>
  )
}
