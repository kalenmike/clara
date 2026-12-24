import { useEffect, useMemo, useRef } from 'react'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { ToolCallList } from '@/components/chat/tool-call-list'
import type { ToolCallTarget } from '@/features/chat/tool-calls'
import { useThreadBackgroundWork } from '@/features/running/use-thread-background-work'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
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
  openRequest,
  onSelectCall,
}: {
  thread: ClaraThread | undefined
  messages: ClaraThreadMessage[]
  status: ChatSnapshot['status']
  openRequest?: number
  onSelectCall: (target: ToolCallTarget) => void
}) {
  const [open, setOpen] = usePersistentAccordion('toolCalls')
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
          <RunState status={status} backgroundCount={backgroundWork.length} />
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
 * Whether the thread is working, shown at the right edge of the header. An idle
 * thread can still have background work.
 */
function RunState({
  status,
  backgroundCount,
}: {
  status: ChatSnapshot['status']
  backgroundCount: number
}) {
  const { live } = useClaraEvents()
  const idle = status.type === 'idle' && backgroundCount === 0
  const running = !idle && status.type !== 'retry' && live
  const label = idle
    ? 'idle'
    : status.type === 'retry'
      ? `retrying ${status.attempt}`
      : !live
        ? 'reconnecting'
        : status.type === 'idle'
          ? `${backgroundCount} in background`
          : 'running'

  return (
    <span
      className="ml-auto flex shrink-0 items-center gap-1.5 text-[10px] font-normal text-muted-foreground"
      title={live ? 'Live event stream connected' : 'Live event stream disconnected'}
    >
      <span
        className={cn(
          'size-1.5 rounded-full',
          idle
            ? 'bg-muted-foreground/40'
            : running
              ? 'animate-pulse bg-emerald-500 motion-reduce:animate-none'
              : 'bg-amber-500'
        )}
      />
      {label}
    </span>
  )
}
