import { useMemo, useState } from 'react'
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
  const [open, setOpen] = useState(true)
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
    <section aria-label="Plan" className="flex max-h-[45%] shrink-0 flex-col border-t">
      <Collapsible open={open} onOpenChange={setOpen} className="flex min-h-0 flex-1 flex-col">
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
        <CollapsibleContent
          forceMount
          className={cn(
            'min-h-0 flex-1 overflow-y-auto p-3 [scrollbar-gutter:stable]',
            !open && 'hidden'
          )}
        >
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
