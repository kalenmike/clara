import type { ClaraThread, ClaraThreadMessage } from '@clara/api-contract'
import { ThreadPlan } from '@/components/layout/thread-plan'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { Button } from '@clara/ui/components/button'
import { cn } from '@clara/ui/lib/utils'
import { Text } from '@clara/ui/components/typography'
import { canRequestPlan, findPlanTodos, planProgress } from '@/features/chat/thread-plan'
import { usePlanRequest } from '@/features/chat/use-plan-request'
import { useThreadContext } from '@/features/chat/use-thread-context'
import { useHarnesses } from '@/features/spaces/use-spaces'
import { usePersistentAccordion } from '@/hooks/use-persistent-accordion'
import { useMemo } from 'react'
import {
  ArrowsClockwiseIcon,
  CaretRightIcon,
  ListChecksIcon,
  SpinnerIcon,
} from '@phosphor-icons/react'

type ThreadPlanDockProps = {
  thread: ClaraThread | undefined
  messages: ClaraThreadMessage[]
  draft: boolean
  busy: boolean
}

/** The agent's todo list, the last section on Info. */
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
    <section aria-label="Plan" className="shrink-0 border-t">
      <Collapsible open={open} onOpenChange={setOpen}>
        <div className="flex items-center transition-colors hover:state-hover">
          <CollapsibleTrigger className="flex min-w-0 flex-1 items-center gap-1.5 px-3 py-2 text-xs font-medium">
            <CaretRightIcon
              className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')}
            />
            <ListChecksIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span>Plan</span>
            {total > 0 && (
              <Text
                as="span"
                size="tiny"
                tone="muted"
                className="ml-auto flex min-w-0 items-center gap-2 pl-2"
              >
                {!open && current && (
                  <span className="truncate" title={current}>
                    {current}
                  </span>
                )}
                <Text as="span" size="inherit" className="shrink-0 tabular-nums">
                  {done}/{total}
                </Text>
              </Text>
            )}
          </CollapsibleTrigger>
          {open && hasPlan && !draft && thread?.todoTool !== false && (
            <Button
              variant="ghost"
              size="icon"
              className="mr-1.5 size-6 shrink-0 text-muted-foreground max-md:size-11"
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
          )}
        </div>
        <CollapsibleContent className="px-3 pt-1 pb-3 text-[11px]">
          <ThreadPlan
            todos={todos}
            draft={draft}
            pending={pending}
            disabled={disabled}
            canRequest={canRequest}
            onRequest={() => void request()}
          />
        </CollapsibleContent>
      </Collapsible>
    </section>
  )
}
