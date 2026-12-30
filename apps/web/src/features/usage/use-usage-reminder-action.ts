import { useCallback, useMemo } from 'react'
import type { ClaraPlanUsage, ClaraPlanUsageWindow, ClaraThread } from '@clara/api-contract'
import { findUsageReminder } from '@/features/usage/usage-reminders'
import { useUsageReminderPush } from '@/features/usage/use-usage-reminder-push'
import {
  useUsageReminders,
  type CreateUsageReminderInput,
} from '@/features/usage/use-usage-reminders'

/** Hub reminder state and actions for one plan usage window. */
export function useUsageReminderAction(
  thread: ClaraThread,
  usage: ClaraPlanUsage,
  window: ClaraPlanUsageWindow
) {
  const { reminders, loading, create, creating, cancel, cancelling } = useUsageReminders(
    thread,
    usage
  )
  const target = useMemo<CreateUsageReminderInput>(
    () => ({ providerID: usage.providerID, plan: usage.plan, windowID: window.id }),
    [usage.providerID, usage.plan, window.id]
  )
  const reminder = findUsageReminder(reminders, target)
  const setReminder = useCallback(() => create(target), [create, target])
  const push = useUsageReminderPush(setReminder)
  const cancelReminder = useCallback(() => {
    if (reminder) cancel(reminder.id)
  }, [cancel, reminder])

  return {
    reminder,
    loading,
    creating,
    cancelling,
    enabling: push.busy,
    message: push.message,
    notify: push.request,
    cancel: cancelReminder,
  }
}
