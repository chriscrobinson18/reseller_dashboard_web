import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import UndoToast from './UndoToast'
import { DelayedDeleteContext, type DelayedDeleteApi, type DelayedDeleteKind, type DelayedDeleteRequest } from '../lib/delayedDelete'

/**
 * App-wide delayed delete (see lib/delayedDelete.ts): holds the one pending
 * delete, renders its Undo bar, and runs it when the bar expires, is
 * dismissed, or another delete starts. A failed delete shows a red message.
 */
export default function DelayedDeleteProvider({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState<(DelayedDeleteRequest & { key: number }) | null>(null)
  const [error, setError] = useState<string | null>(null)
  const pendingRef = useRef(pending)
  useEffect(() => { pendingRef.current = pending }, [pending])

  const commit = useCallback((req: DelayedDeleteRequest) => {
    req.run().catch((e: Error) => setError(`Couldn't delete: ${e.message}`))
  }, [])

  const schedule = useCallback((req: DelayedDeleteRequest) => {
    const prev = pendingRef.current
    if (prev) commit(prev) // a second delete finalizes the first
    setError(null)
    const next = { ...req, key: Date.now() }
    pendingRef.current = next
    setPending(next)
  }, [commit])

  const expire = useCallback(() => {
    const p = pendingRef.current
    pendingRef.current = null
    setPending(null)
    if (p) commit(p)
  }, [commit])

  const undo = useCallback(async () => {
    pendingRef.current = null
    setPending(null)
  }, [])

  const isPending = useCallback(
    (kind: DelayedDeleteKind, id: string | null | undefined) => !!id && !!pending && pending.kind === kind && pending.id === id,
    [pending],
  )

  const api = useMemo<DelayedDeleteApi>(() => ({ schedule, isPending }), [schedule, isPending])

  return (
    <DelayedDeleteContext.Provider value={api}>
      {children}
      {pending && <UndoToast key={pending.key} message={pending.label} onUndo={undo} onExpire={expire} />}
      {error && !pending && (
        <div className="fixed inset-x-0 bottom-4 z-[70] flex justify-center px-4">
          <div className="flex max-w-md items-center gap-3 rounded-xl bg-red-600 px-4 py-2.5 text-sm text-white shadow-lg" role="alert">
            <span className="min-w-0">{error}</span>
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss" className="shrink-0 text-white/80 hover:text-white"><X size={14} /></button>
          </div>
        </div>
      )}
    </DelayedDeleteContext.Provider>
  )
}
