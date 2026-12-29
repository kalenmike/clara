import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import {
  inboxDimSchedule,
  readInboxDimDuration,
  saveInboxDimDuration,
  subscribeInboxDimDuration,
  type InboxDimDurationMs,
} from '@/features/threads/inbox-dim'

/** Browsers clamp longer timeouts; longer waits wake once and arm the remainder. */
const MAX_TIMEOUT_MS = 2_147_483_647

export function useInboxDimDuration() {
  const durationMs = useSyncExternalStore(
    subscribeInboxDimDuration,
    readInboxDimDuration,
    readInboxDimDuration
  )

  const setDurationMs = useCallback((next: InboxDimDurationMs) => {
    saveInboxDimDuration(next)
  }, [])

  return { durationMs, setDurationMs }
}

/**
 * Dim thresholds are resolved on render and one timer waits for the nearest
 * future boundary. There is no clock tick while nothing changes.
 */
export function useInboxDimmedIDs(
  threads: readonly ClaraThread[],
  durationMs: InboxDimDurationMs
): ReadonlySet<string> {
  const [now, setNow] = useState(() => Date.now())
  const refresh = useCallback(() => setNow(Date.now()), [])
  const { dimmed, next } = inboxDimSchedule(threads, durationMs, now)

  useEffect(() => {
    if (next === null) return

    let timer: ReturnType<typeof setTimeout> | undefined
    const arm = () => {
      const remaining = next - Date.now()
      if (remaining <= 0) {
        refresh()
        return
      }
      timer = setTimeout(arm, Math.min(remaining, MAX_TIMEOUT_MS))
    }
    arm()

    return () => {
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [next, refresh])

  useEffect(() => {
    const refreshIfVisible = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', refreshIfVisible)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refreshIfVisible)
      window.removeEventListener('focus', refresh)
    }
  }, [refresh])

  return dimmed
}
