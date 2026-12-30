import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import {
  attentionDimSchedule,
  readAttentionDimDuration,
  saveAttentionDimDuration,
  subscribeAttentionDimDuration,
  type AttentionDimDurationMs,
} from '@/features/threads/attention-dim'

/** Browsers clamp longer timeouts; longer waits wake once and arm the remainder. */
const MAX_TIMEOUT_MS = 2_147_483_647

export function useAttentionDimDuration() {
  const durationMs = useSyncExternalStore(
    subscribeAttentionDimDuration,
    readAttentionDimDuration,
    readAttentionDimDuration
  )

  const setDurationMs = useCallback((next: AttentionDimDurationMs) => {
    saveAttentionDimDuration(next)
  }, [])

  return { durationMs, setDurationMs }
}

/**
 * Dim thresholds are resolved on render and one timer waits for the nearest
 * future boundary. There is no clock tick while nothing changes.
 */
export function useAttentionDimmedIDs(
  threads: readonly ClaraThread[],
  durationMs: AttentionDimDurationMs
): ReadonlySet<string> {
  const [now, setNow] = useState(() => Date.now())
  const refresh = useCallback(() => setNow(Date.now()), [])
  const { dimmed, next } = attentionDimSchedule(threads, durationMs, now)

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
