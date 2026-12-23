import type { ClaraPlanUsageWindow, ClaraThread } from '@clara/api-contract'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { cn } from '@clara/ui/lib/utils'
import { CaretRightIcon, GaugeIcon } from '@phosphor-icons/react'
import { usePlanUsage } from '@/features/usage/use-plan-usage'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { formatDateTime, formatRelativeTime } from '@/lib/format'

/** Collapsible plan usage below Thread info; absent when there is none to show. */
export function PlanUsageDock({ thread }: { thread: ClaraThread | undefined }) {
  const [open, setOpen] = usePersistentAccordion('usage')
  const usage = usePlanUsage(thread)
  if (!usage) return null

  return (
    <section aria-label="Usage" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors hover:bg-sidebar-accent/60">
          <CaretRightIcon
            className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
          />
          <GaugeIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span>Usage</span>
          <span className="ml-auto truncate text-[10px] font-normal text-muted-foreground">
            {usage.plan}
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="space-y-3 px-3 pt-1 pb-3">
            {usage.windows.map((window) => (
              <UsageWindow key={window.id} window={window} />
            ))}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

function UsageWindow({ window }: { window: ClaraPlanUsageWindow }) {
  const percent = Math.round(window.usedPercent)
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate text-muted-foreground">{window.label}</span>
        <span className="shrink-0 font-mono">{percent}% used</span>
      </div>
      <div
        className="h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label={`${window.label} usage`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div
          className={cn(
            'h-full rounded-full bg-foreground/70 transition-all',
            (window.limited || percent > 85) && 'bg-destructive'
          )}
          style={{ width: `${Math.max(2, percent)}%` }}
        />
      </div>
      {(window.limited || window.resetsAt !== undefined) && (
        <p
          className="text-[10px] text-muted-foreground"
          title={window.resetsAt === undefined ? undefined : formatDateTime(window.resetsAt)}
        >
          {[
            window.limited && 'Limit reached',
            window.resetsAt !== undefined && `resets ${formatRelativeTime(window.resetsAt)}`,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
    </div>
  )
}
