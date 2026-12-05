import { useMemo } from 'react'
import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { ThreadPlan } from '@/components/layout/thread-plan'
import { findPlanTodos } from '@/features/chat/thread-plan'
import { useThreadContext } from '@/features/chat/use-thread-context'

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
  const threadID = thread?.id ?? ''
  const contextQuery = useThreadContext(threadID, Boolean(thread))
  const forkedAt = thread?.fork ? thread.time.created : undefined
  const todos = useMemo(
    () =>
      findPlanTodos(messages, { forkedAt }) ?? findPlanTodos(contextQuery.data ?? [], { forkedAt }),
    [contextQuery.data, forkedAt, messages]
  )

  return (
    <div className="flex max-h-[45%] shrink-0 flex-col border-t">
      <div className="min-h-0 flex-1 overflow-y-auto p-3 [scrollbar-gutter:stable]">
        <ThreadPlan
          key={threadID}
          threadID={threadID}
          todos={todos}
          messages={messages}
          draft={draft}
          busy={busy}
        />
      </div>
    </div>
  )
}
