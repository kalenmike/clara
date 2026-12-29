import { useCallback, useRef } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import { Text } from '@clara/ui/components/typography'
import { SidebarSection } from '@clara/ui/patterns/sidebar-section'
import { ThreadInfoPanel, type ThreadHarnessInfo } from '@/components/layout/thread-info-panel'
import { useContextUsage } from '@/features/chat/use-context-usage'
import { useThreadCost } from '@/features/cost/use-thread-cost'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { useSectionOpenRequest } from '@/hooks/use-section-open-request'
import { formatCost } from '@/lib/format'
import { ChartBarIcon } from '@phosphor-icons/react'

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
    <SidebarSection
      ref={sectionRef}
      aria-label="Thread info"
      title="Thread info"
      icon={<ChartBarIcon />}
      open={open}
      onOpenChange={setOpen}
      meta={!open ? <CollapsedSummary thread={thread} snapshot={snapshot} /> : undefined}
    >
      <ThreadInfoPanel
        thread={thread}
        snapshot={snapshot}
        harness={harness}
        onOpenRecords={onOpenRecords}
      />
    </SidebarSection>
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
      variant="caption"
      weight="normal"
      tone="muted"
      className="truncate tabular-nums"
      title="Cost and context used"
    >
      {parts.filter(Boolean).join(' · ')}
    </Text>
  )
}
