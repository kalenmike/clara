import { useEffect, useMemo, useRef } from 'react'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { ToolCallList } from '@/components/chat/tool-call-list'
import { countToolCalls, type ToolCallTarget } from '@/features/chat/tool-calls'
import { useThreadBackgroundWork } from '@/features/running/use-thread-background-work'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { formatCount } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'
import type { ChatSnapshot } from '@clara/sdk'
import { useClaraEvents } from '@clara/sdk-react'
import { CaretRightIcon, TerminalWindowIcon } from '@phosphor-icons/react'

/**
 * Collapsible Tool Calls dock at the bottom of Info. A shortcut request expands
 * it and scrolls it into view.
 */
export function ToolCallsDock({
  thread,
  messages,
  status,
  hasOlder = false,
  openRequest,
  onSelectCall,
}: {
  thread: ClaraThread | undefined
  messages: ClaraThreadMessage[]
  status: ChatSnapshot['status']
  /** Older messages are not loaded, so the count is a minimum. */
  hasOlder?: boolean
  openRequest?: number
  onSelectCall: (target: ToolCallTarget) => void
}) {
  const [open, setOpen] = usePersistentAccordion('toolCalls')
  const count = useMemo(() => countToolCalls(messages), [messages])
  const sectionRef = useRef<HTMLElement>(null)
  const backgroundWork = useThreadBackgroundWork(thread)
  const backgroundToolIDs = useMemo(
    () => new Set(backgroundWork.flatMap((work) => (work.toolID ? [work.toolID] : []))),
    [backgroundWork]
  )

  useEffect(() => {
    if (!openRequest) return
    setOpen(true)
    const frame = window.requestAnimationFrame(() => {
      sectionRef.current?.scrollIntoView({ block: 'nearest' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [openRequest, setOpen])

  return (
    <section ref={sectionRef} aria-label="Tool Calls" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors hover:bg-sidebar-accent/60">
          <CaretRightIcon
            className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
          />
          <TerminalWindowIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span>Tool Calls</span>
          <span className="ml-auto flex shrink-0 items-center gap-2 text-[11px] font-normal text-muted-foreground">
            <RunState status={status} hasBackgroundWork={backgroundWork.length > 0} />
            {count > 0 && (
              <span
                className="tabular-nums"
                title={hasOlder ? 'Calls in the loaded messages' : undefined}
              >
                {formatCount(count)}
                {hasOlder && '+'}
              </span>
            )}
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ToolCallList
            threadID={thread?.id ?? ''}
            messages={messages}
            backgroundToolIDs={backgroundToolIDs}
            onSelect={onSelectCall}
          />
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}

/**
 * What is running, shown at the right edge of the header, or nothing when idle.
 * Background work counts even when the thread itself is idle.
 */
function RunState({
  status,
  hasBackgroundWork,
}: {
  status: ChatSnapshot['status']
  hasBackgroundWork: boolean
}) {
  const { live } = useClaraEvents()
  if (status.type === 'idle' && !hasBackgroundWork) return null
  const running = status.type !== 'retry' && live
  const label =
    status.type === 'retry' ? `retrying ${status.attempt}` : live ? 'running' : 'reconnecting'

  return (
    <span
      className="flex shrink-0 items-center gap-1.5"
      title={live ? 'Live event stream connected' : 'Live event stream disconnected'}
    >
      <span
        className={cn(
          'size-1.5 rounded-full',
          running ? 'animate-pulse bg-emerald-500 motion-reduce:animate-none' : 'bg-amber-500'
        )}
      />
      {label}
    </span>
  )
}
