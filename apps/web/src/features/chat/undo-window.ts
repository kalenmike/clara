import { useEffect, useState } from 'react'

/** How long a just-sent prompt can be taken back from the transcript row. */
export const UNDO_WINDOW_MS = 30_000

/** Remaining time in the send-undo window, never negative. */
export function undoWindowRemaining(createdAt: number, now = Date.now()): number {
  return Math.max(0, createdAt + UNDO_WINDOW_MS - now)
}

export function isWithinUndoWindow(createdAt: number, now = Date.now()): boolean {
  return undoWindowRemaining(createdAt, now) > 0
}

/**
 * True while a message is still inside its send-undo window. The timeout clears
 * the control without another render trigger; it never runs for messages the
 * caller has already decided not to offer undo on.
 */
export function useUndoWindow(createdAt: number, enabled = true): boolean {
  const [open, setOpen] = useState(() => enabled && isWithinUndoWindow(createdAt))

  useEffect(() => {
    if (!enabled) {
      setOpen(false)
      return
    }
    const remaining = undoWindowRemaining(createdAt)
    if (remaining <= 0) {
      setOpen(false)
      return
    }
    setOpen(true)
    const timer = window.setTimeout(() => setOpen(false), remaining)
    return () => window.clearTimeout(timer)
  }, [createdAt, enabled])

  return open
}
