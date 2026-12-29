import { useMemo, useState } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Text } from '@clara/ui/components/typography'
import { THREAD_COLUMN } from '@/components/chat/thread-column'
import { SubagentRow } from '@/components/threads/subagent-row'
import { useRunningSubagentThreads } from '@/features/threads/use-subagent-threads'
import { useThreadMailboxSignals } from '@/features/threads/use-thread-mailbox'
import { useActiveThreads } from '@/features/threads/use-threads'
import { cn } from '@clara/ui/lib/utils'
import { CaretDownIcon, RobotIcon } from '@phosphor-icons/react'

/**
 * A slim bar above the request boxes while sub-agents of the open thread run.
 * It folds like a request box but starts closed, and lists the same rows as
 * the Sub-agents dock. Stopping them stays with the header's stop button.
 */
export function RunningSubagentsPanel({
  thread,
  spaceID,
}: {
  thread: ClaraThread
  spaceID: string | undefined
}) {
  const running = useRunningSubagentThreads(thread)
  const activeQuery = useActiveThreads()
  const [open, setOpen] = useState(false)
  const ordered = useMemo(
    () => [...running].sort((a, b) => b.time.updated - a.time.updated),
    [running]
  )
  const { signals } = useThreadMailboxSignals(ordered)

  if (ordered.length === 0) return null

  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      role="region"
      aria-label="Running sub-agents"
      data-rain="none"
      className="shrink-0 border-b bg-primary/5"
    >
      <div className={cn(THREAD_COLUMN, 'px-2 md:px-4')}>
        <CollapsibleTrigger className="flex w-full items-center gap-2 rounded-md px-1 py-1.5 text-left text-xs transition-colors hover:state-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none max-md:min-h-11">
          <RobotIcon className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
          <Text as="span" size="inherit" weight="medium" className="min-w-0 flex-1 truncate">
            Waiting on {ordered.length} {ordered.length === 1 ? 'subagent' : 'subagents'}
          </Text>
          <CaretDownIcon
            aria-hidden="true"
            className={cn(
              'size-3.5 shrink-0 text-muted-foreground transition-transform',
              open && 'rotate-180'
            )}
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <RunningSubagentList
            subagents={ordered}
            spaceID={spaceID}
            active={activeQuery.data}
            signals={signals}
          />
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}

/** Rendered on its own by tests, because the closed panel does not mount it. */
export function RunningSubagentList({
  subagents,
  spaceID,
  active,
  signals,
}: {
  subagents: readonly ClaraThread[]
  spaceID: string | undefined
  active: Readonly<Record<string, unknown>> | undefined
  signals: ReadonlyMap<string, ThreadMailboxSignals>
}) {
  return (
    <div className="max-h-[min(40vh,14rem)] overflow-y-auto pb-1.5 [scrollbar-gutter:stable] [scrollbar-width:thin]">
      {subagents.map((child) => (
        <SubagentRow
          key={child.id}
          thread={child}
          spaceID={spaceID}
          active={Boolean(active?.[child.id])}
          signals={signals.get(child.id)}
        />
      ))}
    </div>
  )
}
