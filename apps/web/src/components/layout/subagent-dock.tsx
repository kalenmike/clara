import { useMemo } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { cn } from '@clara/ui/lib/utils'
import { SubagentRow } from '@/components/threads/subagent-row'
import { subagentThreads } from '@/features/threads/thread-subagents'
import { useActiveThreads } from '@/features/threads/use-threads'
import { useThreadMailboxSignals } from '@/features/threads/use-thread-mailbox'
import { useSubagentThreads } from '@/features/threads/use-subagent-threads'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { RobotIcon, CaretRightIcon, SpinnerIcon } from '@phosphor-icons/react'

/**
 * The open thread's delegated runs. A dock pinned below both Info and Files,
 * and every row opens its child thread.
 */
export function SubagentDock({
  thread,
  spaceID,
}: {
  thread: ClaraThread | undefined
  spaceID: string | undefined
}) {
  const [open, setOpen] = usePersistentAccordion('subagents')
  const childrenQuery = useSubagentThreads(thread?.id)
  const activeQuery = useActiveThreads()

  const children = useMemo(() => childrenQuery.data?.data ?? [], [childrenQuery.data])
  const pending = childrenQuery.isPending
  const failed = childrenQuery.isError

  const subagents = useMemo(() => subagentThreads(children), [children])
  const ordered = useMemo(
    () => [...subagents].sort((a, b) => b.time.updated - a.time.updated),
    [subagents]
  )
  const { signals } = useThreadMailboxSignals(ordered)
  const targetSpace = spaceID ?? thread?.spaceID

  return (
    <section aria-label="Sub-agents" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors hover:bg-sidebar-accent/60">
          <CaretRightIcon
            className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
          />
          <RobotIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span>Sub-agents</span>
          <span className="ml-auto font-mono text-[10px] tabular-nums text-muted-foreground">
            {pending ? '—' : ordered.length}
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="max-h-56 overflow-y-auto px-2 pb-2 [scrollbar-gutter:stable] [scrollbar-width:thin]">
            {pending ? (
              <div className="flex items-center gap-2 px-2 py-2 text-[11px] text-muted-foreground">
                <SpinnerIcon className="size-3.5 animate-spin" />
                Loading sub-agents…
              </div>
            ) : failed ? (
              <div className="px-2 py-2 text-[11px] text-muted-foreground">
                Could not load sub-agents.{' '}
                <button
                  type="button"
                  className="underline"
                  onClick={() => void childrenQuery.refetch()}
                >
                  Retry
                </button>
              </div>
            ) : ordered.length === 0 ? (
              <div className="px-2 py-2 text-[11px] text-muted-foreground">
                No sub-agents for this thread.
              </div>
            ) : (
              ordered.map((child) => (
                <SubagentRow
                  key={child.id}
                  thread={child}
                  spaceID={targetSpace}
                  active={Boolean(activeQuery.data?.[child.id])}
                  signals={signals.get(child.id)}
                />
              ))
            )}
          </div>
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
