import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { ThreadPlan } from '@/components/layout/thread-plan'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { SidebarSection } from '@clara/ui/patterns/sidebar-section'
import { canRequestPlan, findPlanTodos, planProgress } from '@/features/chat/thread-plan'
import { usePlanRequest } from '@/features/chat/use-plan-request'
import { useThreadContext } from '@/features/chat/use-thread-context'
import { useHarnesses } from '@/features/spaces/use-spaces'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { useMemo } from 'react'
import { ArrowsClockwiseIcon, ListChecksIcon, SpinnerIcon } from '@phosphor-icons/react'

type ThreadPlanDockProps = {
  thread: ClaraThread | undefined
  messages: ClaraThreadMessage[]
  draft: boolean
  busy: boolean
}

/** The agent's todo list, below Sub-agents on Activity. */
export function ThreadPlanDock(props: ThreadPlanDockProps) {
  // A request belongs to one thread, so switching threads starts over.
  return <PlanDock key={props.thread?.id ?? 'none'} {...props} />
}

function PlanDock({ thread, messages, draft, busy }: ThreadPlanDockProps) {
  const [open, setOpen] = usePersistentAccordion('plan')
  const threadID = thread?.id ?? ''
  const contextQuery = useThreadContext(threadID, Boolean(thread))
  const forkedAt = thread?.fork ? thread.time.created : undefined
  const todos = useMemo(
    () =>
      findPlanTodos(messages, { forkedAt }) ??
      findPlanTodos(contextQuery.data ?? [], { forkedAt }) ??
      [],
    [contextQuery.data, forkedAt, messages]
  )
  const hasPlan = todos.length > 0
  const { done, total, current } = planProgress(todos)
  const { pending, request } = usePlanRequest({ threadID, messages, hasPlan, busy })
  const disabled = pending || !threadID
  const harness = useHarnesses().data?.find((item) => item.harnessID === thread?.harnessID)
  const canRequest = canRequestPlan(harness, thread)

  return (
    <SidebarSection
      aria-label="Plan"
      title="Plan"
      icon={<ListChecksIcon />}
      open={open}
      onOpenChange={setOpen}
      meta={
        total > 0 ? (
          <Text
            as="span"
            variant="caption"
            tone="muted"
            className="flex min-w-0 items-center gap-2 pl-2"
          >
            {!open && current && (
              <span className="truncate" title={current}>
                {current}
              </span>
            )}
            <Text as="span" variant="inherit" className="shrink-0 tabular-nums">
              {done}/{total}
            </Text>
          </Text>
        ) : undefined
      }
      actions={
        open && hasPlan && !draft && thread?.todoTool !== false ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-6 shrink-0 text-muted-foreground max-md:size-11"
            onClick={() => void request()}
            disabled={disabled}
            title={pending ? 'Requesting an update…' : 'Request Update'}
          >
            {pending ? (
              <SpinnerIcon className="size-3.5 animate-spin max-md:size-5" />
            ) : (
              <ArrowsClockwiseIcon className="size-3.5 max-md:size-5" />
            )}
            <span className="sr-only">Request Update</span>
          </Button>
        ) : undefined
      }
    >
      <Text as="div" variant="caption">
        <ThreadPlan
          todos={todos}
          draft={draft}
          pending={pending}
          disabled={disabled}
          canRequest={canRequest}
          onRequest={() => void request()}
        />
      </Text>
    </SidebarSection>
  )
}
