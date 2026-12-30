import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useClaraPush } from '@clara/sdk-react'
import { useNotificationPermission } from '@/features/notifications/use-notification-permission'
import {
  pendingReminderPushOutcome,
  startReminderPush,
  type ReminderPushOutcome,
  type ReminderPushStart,
} from '@/features/usage/usage-reminder-push'

/** First-click push enablement for a usage reminder, with an inline failure message. */
export function useUsageReminderPush(onReady: () => void) {
  const push = useClaraPush()
  const { enabled, available, busy, error, reason, count, enable } = push
  const { permission } = useNotificationPermission()
  const [waiting, setWaiting] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const onReadyRef = useRef(onReady)
  onReadyRef.current = onReady
  const pushState = useMemo(
    () => ({ enabled, available, busy, error, reason, count }),
    [enabled, available, busy, error, reason, count]
  )

  useEffect(() => {
    if (!waiting) return
    const outcome: ReminderPushOutcome = pendingReminderPushOutcome(pushState, permission)
    if (outcome.action === 'wait') return
    setWaiting(false)
    if (outcome.action === 'create') onReadyRef.current()
    else setMessage(outcome.message)
  }, [waiting, pushState, permission])

  const request = useCallback(() => {
    setMessage(null)
    const step: ReminderPushStart = startReminderPush(pushState, permission)
    if (step.action === 'create') {
      onReadyRef.current()
      return
    }
    if (step.action === 'error') {
      setMessage(step.message)
      return
    }
    setWaiting(true)
    if (step.action === 'enable') {
      void enable().catch((cause: unknown) => {
        setWaiting(false)
        setMessage(
          cause instanceof Error ? cause.message : 'Push notifications could not be enabled'
        )
      })
    }
  }, [pushState, permission, enable])

  return { busy: pushState.busy || waiting, message, request }
}
