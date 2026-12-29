import { useCallback, useRef } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Text } from '@clara/ui/components/typography'
import { ThreadInfoPanel, type ThreadHarnessInfo } from '@/components/layout/thread-info-panel'
import { useContextUsage } from '@/features/chat/use-context-usage'
import { useThreadCost } from '@/features/cost/use-thread-cost'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { useSectionOpenRequest } from '@/hooks/use-section-open-request'
import { formatCost } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import { CaretRightIcon, ChartBarIcon } from '@phosphor-icons/react'

/**
 * Collapsible Thread info dock at the top of Info. A shortcut request expands
 * it and scrolls it into view.
 */
export function ThreadInfoDock({
  thread,
  snapshot,
  harness,
  openRequested,
  onOpenRequestHandled,
  onOpenRecords,
}: {
  thread: ClaraThread | undefined
  snapshot: ChatSnapshot
  harness?: ThreadHarnessInfo
  /** A shortcut asked for this section and it has not opened yet. */
  openRequested?: boolean
  onOpenRequestHandled?: () => void
  onOpenRecords?: () => void
}) {
  const [open, setOpen] = usePersistentAccordion('threadInfo')
  const sectionRef = useRef<HTMLElement>(null)

  const openSection = useCallback(() => {
    setOpen(true)
  }, [setOpen])
  useSectionOpenRequest({
    requested: openRequested,
    open: openSection,
    sectionRef,
    onHandled: onOpenRequestHandled,
  })

  return (
    <section ref={sectionRef} aria-label="Thread info" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors hover:state-hover">
          <CaretRightIcon
            className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
          />
          <ChartBarIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span>Thread info</span>
          {!open && <CollapsedSummary thread={thread} snapshot={snapshot} />}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-3 pt-1 pb-3">
            <ThreadInfoPanel
              thread={thread}
              snapshot={snapshot}
              harness={harness}
              onOpenRecords={onOpenRecords}
            />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

/** Cost and context used, so the closed header still answers the common question. */
function CollapsedSummary({
  thread,
  snapshot,
}: {
  thread: ClaraThread | undefined
  snapshot: ChatSnapshot
}) {
  const { percent } = useContextUsage(thread, snapshot)
  const cost = useThreadCost(thread, snapshot)
  const parts = [
    cost.status === 'unavailable'
      ? undefined
      : formatCost(cost.value, { estimated: cost.status === 'estimated' }),
    percent === undefined ? undefined : `${percent}%`,
  ]
  return (
    <Text
      as="span"
      size="tiny"
      weight="normal"
      tone="muted"
      className="ml-auto truncate tabular-nums"
      title="Cost and context used"
    >
      {parts.filter(Boolean).join(' · ')}
    </Text>
  )
}
