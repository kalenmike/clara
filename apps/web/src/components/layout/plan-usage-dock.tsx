import type { ClaraPlanUsage, ClaraPlanUsageWindow, ClaraThread } from '@clara/api-contract'
import { Text } from '@clara/ui/components/typography'
import { SidebarSection } from '@clara/ui/patterns/sidebar-section'
import { GaugeIcon } from '@phosphor-icons/react'
import { InfoHeading, InfoSection, UsageBar } from '@/components/layout/thread-info-parts'
import { UsageReminderAction } from '@/features/usage/usage-reminder-action'
import { usePlanUsage } from '@/features/usage/use-plan-usage'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { formatDateTime, formatRelativeTime } from '@/lib/format'

/** Collapsible plan usage below Thread info; absent when there is none to show. */
export function PlanUsageDock({ thread }: { thread: ClaraThread | undefined }) {
  const [open, setOpen] = usePersistentAccordion('usage')
  const usage = usePlanUsage(thread)
  if (!usage) return null
  const mostUsed = usage.windows.reduce((highest, window) =>
    window.usedPercent > highest.usedPercent ? window : highest
  )
  const highest = Math.round(mostUsed.usedPercent)

  return (
    <SidebarSection
      aria-label="Usage"
      title="Usage"
      icon={<GaugeIcon />}
      open={open}
      onOpenChange={setOpen}
      meta={
        <Text
          as="span"
          variant="caption"
          tone="muted"
          className="truncate tabular-nums"
          title={open ? undefined : `${mostUsed.label} · ${highest}% on ${usage.plan}`}
        >
          {open ? usage.plan : `${mostUsed.label} · ${highest}%`}
        </Text>
      }
    >
      <Text as="div" variant="caption" className="space-y-3">
        {usage.windows.map((window) => (
          <UsageWindow key={window.id} thread={thread} usage={usage} window={window} />
        ))}
      </Text>
    </SidebarSection>
  )
}

/** One limit on one line above its bar, with the exact reset time in its tip. */
function UsageWindow({
  thread,
  usage,
  window,
}: {
  thread: ClaraThread | undefined
  usage: ClaraPlanUsage
  window: ClaraPlanUsageWindow
}) {
  const percent = Math.round(window.usedPercent)
  const { limited, resetsAt } = window
  const action =
    thread && limited && resetsAt !== undefined ? (
      <UsageReminderAction thread={thread} usage={usage} window={window} />
    ) : undefined
  return (
    <InfoSection
      label={`${window.label} details`}
      facts={resetsAt === undefined ? [] : [{ label: 'Resets', value: formatDateTime(resetsAt) }]}
      action={action}
      className="space-y-1.5"
    >
      <InfoHeading
        label={window.label}
        detail={resetsAt === undefined ? undefined : `resets ${formatRelativeTime(resetsAt)}`}
        value={`${percent}%`}
      />
      <UsageBar label={`${window.label} usage`} percent={percent} limited={limited} />
      {limited && (
        <Text variant="inherit" tone="destructive">
          Limit reached
        </Text>
      )}
    </InfoSection>
  )
}
