import { useEffect, useRef, useState } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import type { ChatSnapshot } from '@clara/sdk'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { ThreadInfoPanel, type ThreadHarnessInfo } from '@/components/layout/thread-info-panel'
import { cn } from '@clara/ui/lib/utils'
import { CaretRightIcon, ChartBarIcon } from '@phosphor-icons/react'

/**
 * Collapsible Thread info dock pinned above Git. The accordion starts open;
 * a shortcut request expands it and scrolls it into view.
 */
export function ThreadInfoDock({
  thread,
  snapshot,
  harness,
  openRequest,
}: {
  thread: ClaraThread | undefined
  snapshot: ChatSnapshot
  harness?: ThreadHarnessInfo
  openRequest?: number
}) {
  const [open, setOpen] = useState(true)
  const sectionRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (!openRequest) return
    setOpen(true)
    const frame = window.requestAnimationFrame(() => {
      sectionRef.current?.scrollIntoView({ block: 'nearest' })
    })
    return () => window.cancelAnimationFrame(frame)
  }, [openRequest])

  return (
    <section ref={sectionRef} aria-label="Thread info" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors hover:bg-sidebar-accent/60">
          <CaretRightIcon
            className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
          />
          <ChartBarIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span>Thread info</span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="max-h-56 overflow-y-auto px-3 pt-1 pb-3 [scrollbar-gutter:stable] [scrollbar-width:thin]">
            <ThreadInfoPanel thread={thread} snapshot={snapshot} harness={harness} />
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
