import { useMemo } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { cn } from '@clara/ui/lib/utils'
import { Text } from '@clara/ui/components/typography'
import { SubagentRow } from '@/components/threads/subagent-row'
import { subagentThreads } from '@/features/threads/thread-subagents'
import { useActiveThreads } from '@/features/threads/use-threads'
import { useThreadMailboxSignals } from '@/features/threads/use-thread-mailbox'
import { useSubagentThreads } from '@/features/threads/use-subagent-threads'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { RobotIcon, CaretRightIcon } from '@phosphor-icons/react'

/**
 * The open thread's delegated runs, or nothing when it has none. It sits
 * below Tool Calls on Info, and each row opens its child thread.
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
  // A failed refresh keeps the rows it already has.
  const failed = childrenQuery.isError && !childrenQuery.data

  const subagents = useMemo(() => subagentThreads(children), [children])
  const ordered = useMemo(
    () => [...subagents].sort((a, b) => b.time.updated - a.time.updated),
    [subagents]
  )
  const { signals } = useThreadMailboxSignals(ordered)
  const targetSpace = spaceID ?? thread?.spaceID
  const running = ordered.filter((child) => activeQuery.data?.[child.id]).length

  // Most threads delegate nothing, so the dock appears with the first child run.
  if (!failed && ordered.length === 0) return null

  return (
    <section aria-label="Sub-agents" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors hover:state-hover">
          <CaretRightIcon
            className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
          />
          <RobotIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span>Sub-agents</span>
          {!failed && (
            <Text
              as="span"
              size="tiny"
              tone="muted"
              className="ml-auto flex shrink-0 items-center gap-1.5 tabular-nums"
            >
              {running > 0 && (
                <span
                  aria-hidden
                  className="size-1.5 animate-pulse rounded-full bg-emerald-500 motion-reduce:animate-none"
                />
              )}
              {running > 0 ? `${running} of ${ordered.length} running` : ordered.length}
            </Text>
          )}
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="max-h-56 overflow-y-auto px-1.5 pb-2 [scrollbar-gutter:stable] [scrollbar-width:thin]">
            {failed ? (
              <Text as="div" size="tiny" tone="muted" className="px-1.5 py-2">
                Could not load sub-agents.{' '}
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto p-0 text-[11px] underline"
                  onClick={() => void childrenQuery.refetch()}
                >
                  Retry
                </Button>
              </Text>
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
