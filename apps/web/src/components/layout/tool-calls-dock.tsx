import { useEffect, useRef } from 'react'
import type { ClaraThreadMessage } from '@clara/api-contract'
import { PairTerminal } from '@/components/chat/pair-terminal'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { cn } from '@clara/ui/lib/utils'
import type { ChatSnapshot } from '@clara/sdk'
import { CaretRightIcon, TerminalWindowIcon } from '@phosphor-icons/react'

/**
 * Collapsible Tool Calls dock at the bottom of Info. A shortcut request expands
 * it and scrolls it into view.
 */
export function ToolCallsDock({
  threadID,
  title,
  directory,
  messages,
  status,
  openRequest,
}: {
  threadID: string
  title?: string
  directory?: string
  messages: ClaraThreadMessage[]
  status: ChatSnapshot['status']
  openRequest?: number
}) {
  const [open, setOpen] = usePersistentAccordion('toolCalls')
  const sectionRef = useRef<HTMLElement>(null)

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
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-3 pt-1 pb-3">
            <div className="h-64 overflow-hidden rounded-md border">
              <PairTerminal
                threadID={threadID}
                title={title}
                directory={directory}
                messages={messages}
                status={status}
              />
            </div>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
