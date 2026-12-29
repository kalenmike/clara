import type { ClaraPlanUsageWindow, ClaraThread } from '@clara/api-contract'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { cn } from '@clara/ui/lib/utils'
import { Text } from '@clara/ui/components/typography'
import { CaretRightIcon, GaugeIcon } from '@phosphor-icons/react'
import { InfoHeading, InfoSection, UsageBar } from '@/components/layout/thread-info-parts'
import { usePlanUsage } from '@/features/usage/use-plan-usage'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { formatDateTime, formatRelativeTime } from '@/lib/format'

/** Collapsible plan usage below Thread info; absent when there is none to show. */
export function PlanUsageDock({ thread }: { thread: ClaraThread | undefined }) {
  const [open, setOpen] = usePersistentAccordion('usage')
  const usage = usePlanUsage(thread)
  if (!usage) return null
  const highest = Math.round(Math.max(...usage.windows.map((window) => window.usedPercent)))

  return (
    <section aria-label="Usage" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors hover:state-hover">
          <CaretRightIcon
            className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
          />
          <GaugeIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span>Usage</span>
          <Text
            as="span"
            size="tiny"
            tone="muted"
            className="ml-auto truncate tabular-nums"
            title={open ? undefined : 'Plan and its most used limit'}
          >
            {open ? usage.plan : `${usage.plan} · ${highest}%`}
          </Text>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <Text as="div" size="tiny" className="space-y-3 px-3 pt-1 pb-3">
            {usage.windows.map((window) => (
              <UsageWindow key={window.id} window={window} />
            ))}
          </Text>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

/** One limit on one line above its bar, with the exact reset time in its tip. */
function UsageWindow({ window }: { window: ClaraPlanUsageWindow }) {
  const percent = Math.round(window.usedPercent)
  const { limited, resetsAt } = window
  return (
    <InfoSection
      label={`${window.label} details`}
      facts={resetsAt === undefined ? [] : [{ label: 'Resets', value: formatDateTime(resetsAt) }]}
      className="space-y-1.5"
    >
      <InfoHeading
        label={window.label}
        detail={resetsAt === undefined ? undefined : `resets ${formatRelativeTime(resetsAt)}`}
        value={`${percent}%`}
      />
      <UsageBar label={`${window.label} usage`} percent={percent} limited={limited} />
      {limited && (
        <Text size="inherit" tone="destructive">
          Limit reached
        </Text>
      )}
    </InfoSection>
  )
}
