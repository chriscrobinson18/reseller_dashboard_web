import { createContext, useContext } from 'react'

/**
 * Delayed deletes (2026-12-24): a delete is hidden for a few seconds with an
 * Undo bar, and only runs when the bar expires or is dismissed, or when the
 * next delete starts. One pending delete at a time, app-wide, so the
 * countdown survives page changes. Closing or reloading the tab mid-countdown
 * leaves the record in place (the delete never ran), the safe direction.
 * Provider: components/DelayedDeleteProvider.tsx (mounted in Layout).
 */
export type DelayedDeleteKind = 'transaction' | 'bundle' | 'trade'

export interface DelayedDeleteRequest {
  kind: DelayedDeleteKind
  id: string
  /** Bar text, e.g. "Deleted Amazon ($12.00)". */
  label: string
  /** The real delete, run when the countdown ends. */
  run: () => Promise<void>
}

export interface DelayedDeleteApi {
  /** Hide now; delete after the countdown unless undone. */
  schedule: (req: DelayedDeleteRequest) => void
  /** True while this record's delete is counting down (hide it from lists). */
  isPending: (kind: DelayedDeleteKind, id: string | null | undefined) => boolean
}

export const DelayedDeleteContext = createContext<DelayedDeleteApi>({
  // Outside the provider (e.g. tests), run at once and hide nothing.
  schedule: req => { void req.run() },
  isPending: () => false,
})

export function useDelayedDelete(): DelayedDeleteApi {
  return useContext(DelayedDeleteContext)
}
