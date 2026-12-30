import { useCallback, useMemo, useRef } from 'react'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { ToolCallList } from '@/components/chat/tool-call-list'
import { countRunningCalls, type ToolCallTarget } from '@/features/chat/tool-calls'
import { useThreadBackgroundWork } from '@/features/running/use-thread-background-work'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { useSectionOpenRequest } from '@/hooks/use-section-open-request'
import { formatCount } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import { Text } from '@clara/ui/components/typography'
import { SidebarSection } from '@clara/ui/patterns/sidebar-section'
import type { ChatSnapshot } from '@clara/sdk'
import { useClaraEvents } from '@clara/sdk-react'
import { TerminalWindowIcon } from '@phosphor-icons/react'

/**
 * Collapsible Tool Calls section at the top of Activity. A shortcut request
 * expands it and scrolls it into view.
 */
export function ToolCallsDock({
  thread,
  messages,
  status,
  openRequested,
  onOpenRequestHandled,
  onSelectCall,
}: {
  thread: ClaraThread | undefined
  messages: ClaraThreadMessage[]
  status: ChatSnapshot['status']
  /** A shortcut asked for this section and it has not opened yet. */
  openRequested?: boolean
  onOpenRequestHandled?: () => void
  onSelectCall: (target: ToolCallTarget) => void
}) {
  const [open, setOpen] = usePersistentAccordion('toolCalls')
  const sectionRef = useRef<HTMLElement>(null)
  const backgroundWork = useThreadBackgroundWork(thread)
  const backgroundToolIDs = useMemo(
    () => new Set(backgroundWork.flatMap((work) => (work.toolID ? [work.toolID] : []))),
    [backgroundWork]
  )

  const threadIdle = status.type === 'idle'
  const running = useMemo(
    () => countRunningCalls(messages, backgroundWork, threadIdle),
    [backgroundWork, messages, threadIdle]
  )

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
      aria-label="Tool Calls"
      title="Tool Calls"
      icon={<TerminalWindowIcon />}
      open={open}
      onOpenChange={setOpen}
      meta={<RunState status={status} running={running} />}
      contentPadding="none"
    >
      <ToolCallList
        threadID={thread?.id ?? ''}
        messages={messages}
        backgroundToolIDs={backgroundToolIDs}
        onSelect={onSelectCall}
      />
    </SidebarSection>
  )
}

/**
 * How many calls are running, shown at the right edge of the header. Trouble
 * with the run or the event stream takes the count's place.
 */
function RunState({ status, running }: { status: ChatSnapshot['status']; running: number }) {
  const { live } = useClaraEvents()
  const retrying = status.type === 'retry'
  const reconnecting = !live && (status.type !== 'idle' || running > 0)
  const label = retrying
    ? `retrying ${status.attempt}`
    : reconnecting
      ? 'reconnecting'
      : running > 0
        ? `${formatCount(running)} running`
        : 'idle'

  return (
    <Text
      as="span"
      variant="caption"
      tone="muted"
      className="flex shrink-0 items-center gap-1.5 tabular-nums"
      title={live ? 'Live event stream connected' : 'Live event stream disconnected'}
    >
      <span
        className={cn(
          'size-1.5 rounded-full',
          retrying || reconnecting
            ? 'bg-amber-500'
            : running > 0
              ? 'animate-pulse bg-emerald-500 motion-reduce:animate-none'
              : 'bg-muted-foreground/40'
        )}
      />
      {label}
    </Text>
  )
}
