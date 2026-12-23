import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { ThreadPlan } from '@/components/layout/thread-plan'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { cn } from '@clara/ui/lib/utils'
import { findPlanTodos } from '@/features/chat/thread-plan'
import { useThreadContext } from '@/features/chat/use-thread-context'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { useMemo } from 'react'
import { CaretRightIcon, ListChecksIcon } from '@phosphor-icons/react'

export function ThreadPlanDock({
  thread,
  messages,
  draft,
  busy,
}: {
  thread: ClaraThread | undefined
  messages: ClaraThreadMessage[]
  draft: boolean
  busy: boolean
}) {
  const [open, setOpen] = usePersistentAccordion('plan')
  const threadID = thread?.id ?? ''
  const contextQuery = useThreadContext(threadID, Boolean(thread))
  const forkedAt = thread?.fork ? thread.time.created : undefined
  const todos = useMemo(
    () =>
      findPlanTodos(messages, { forkedAt }) ?? findPlanTodos(contextQuery.data ?? [], { forkedAt }),
    [contextQuery.data, forkedAt, messages]
  )
  const list = todos ?? []
  const hasPlan = list.length > 0
  const done = list.filter((todo) => todo.status === 'completed').length

  return (
    <section aria-label="Plan" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger className="flex w-full items-center gap-1.5 px-3 py-2 text-xs font-medium transition-colors hover:bg-sidebar-accent/60">
          <CaretRightIcon
            className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
          />
          <ListChecksIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <span>Plan</span>
          {hasPlan && (
            <span className="ml-auto font-mono text-[10px] tabular-nums text-muted-foreground">
              {done}/{list.length}
            </span>
          )}
        </CollapsibleTrigger>
        <CollapsibleContent forceMount className={cn('p-3', !open && 'hidden')}>
          <ThreadPlan
            key={threadID}
            threadID={threadID}
            todos={todos}
            messages={messages}
            draft={draft}
            busy={busy}
          />
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
