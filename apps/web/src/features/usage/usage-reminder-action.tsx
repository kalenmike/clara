import type { ClaraPlanUsage, ClaraPlanUsageWindow, ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { BellIcon, SpinnerIcon } from '@phosphor-icons/react'
import { useUsageReminderAction } from '@/features/usage/use-usage-reminder-action'

type UsageReminderActionProps = {
  thread: ClaraThread
  usage: ClaraPlanUsage
  window: ClaraPlanUsageWindow
}

/**
 * Set or cancel a hub reminder for one exhausted limit. Lives in the limit's
 * details tip, so it is reachable by hover, tap, and keyboard like the tip.
 */
export function UsageReminderAction(props: UsageReminderActionProps) {
  const action = useUsageReminderAction(props.thread, props.usage, props.window)
  if (action.reminder) return <PendingReminder action={action} />
  return <SetReminder action={action} />
}

type ReminderAction = ReturnType<typeof useUsageReminderAction>

function PendingReminder({ action }: { action: ReminderAction }) {
  return (
    <div className="mt-2 space-y-1.5">
      <Text as="div" variant="inherit" tone="muted" className="flex items-center gap-1.5">
        <BellIcon aria-hidden className="size-3 shrink-0" />
        Reminder pending
      </Text>
      <Button
        type="button"
        variant="outline"
        size="xs"
        className="w-full max-md:h-11"
        disabled={action.cancelling}
        onClick={action.cancel}
      >
        {action.cancelling && <SpinnerIcon aria-hidden className="animate-spin" />}
        {action.cancelling ? 'Cancelling…' : 'Cancel'}
      </Button>
    </div>
  )
}

function SetReminder({ action }: { action: ReminderAction }) {
  const busy = action.creating || action.enabling
  const label = action.enabling
    ? 'Enabling notifications…'
    : action.creating
      ? 'Setting reminder…'
      : 'Notify me when it resets'

  return (
    <div className="mt-2 space-y-1">
      <Button
        type="button"
        variant="outline"
        size="xs"
        className="w-full max-md:h-11"
        disabled={action.loading || busy}
        onClick={action.notify}
      >
        {busy && <SpinnerIcon aria-hidden className="animate-spin" />}
        {!busy && <BellIcon aria-hidden />}
        {label}
      </Button>
      {action.message && (
        <Text as="p" role="alert" variant="caption" tone="destructive" className="wrap-anywhere">
          {action.message}
        </Text>
      )}
    </div>
  )
}
