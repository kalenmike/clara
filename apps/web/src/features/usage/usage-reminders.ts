import type { ClaraUsageReminder } from '@clara/api-contract'

export type UsageReminderIdentity = {
  providerID: string
  plan: string
  windowID: string
}

export const usageRemindersRoot = ['usage-reminders'] as const

export function usageRemindersKey(harnessID: string | undefined) {
  return [...usageRemindersRoot, harnessID ?? 'none'] as const
}

export function findUsageReminder(
  reminders: readonly ClaraUsageReminder[],
  identity: UsageReminderIdentity
): ClaraUsageReminder | undefined {
  return reminders.find(
    (reminder) =>
      reminder.providerID === identity.providerID &&
      reminder.plan === identity.plan &&
      reminder.windowID === identity.windowID
  )
}

export function upsertUsageReminder(
  reminders: readonly ClaraUsageReminder[] | undefined,
  reminder: ClaraUsageReminder
): ClaraUsageReminder[] {
  const current = reminders ?? []
  if (!current.some((item) => item.id === reminder.id)) return [...current, reminder]
  return current.map((item) => (item.id === reminder.id ? reminder : item))
}

export function removeUsageReminder(
  reminders: readonly ClaraUsageReminder[] | undefined,
  reminderID: string
): ClaraUsageReminder[] {
  return (reminders ?? []).filter((item) => item.id !== reminderID)
}
