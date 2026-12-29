import { PlanTodoList } from '@/components/chat/plan-todo-list'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
import { planProgress, type PlanTodo } from '@/features/chat/thread-plan'
import { SpinnerIcon, ListChecksIcon } from '@phosphor-icons/react'

/** The open Plan dock: progress above the steps, or a way to ask for a plan. */
export function ThreadPlan({
  todos,
  draft,
  pending,
  disabled,
  canRequest,
  onRequest,
}: {
  todos: readonly PlanTodo[]
  draft: boolean
  pending: boolean
  disabled: boolean
  /** False when the agent has no to-do tool to answer with. */
  canRequest: boolean
  onRequest: () => void
}) {
  if (draft)
    return (
      <Text size="inherit" tone="muted">
        Send your thread to view the plan.
      </Text>
    )

  if (todos.length === 0 && !canRequest) {
    return (
      <Text size="inherit" tone="muted">
        No plan yet. One shows here if the agent keeps a to-do list.
      </Text>
    )
  }

  if (todos.length === 0) {
    return (
      <div className="space-y-2">
        <Text size="inherit" tone="muted">
          No plan yet.
        </Text>
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="h-7 w-full gap-1 text-[11px] max-md:h-11 max-md:text-sm"
          onClick={onRequest}
          disabled={disabled}
        >
          {pending ? (
            <SpinnerIcon className="size-3.5 animate-spin" />
          ) : (
            <ListChecksIcon className="size-3.5" />
          )}
          {pending ? 'Requesting…' : 'Request Plan'}
        </Button>
      </div>
    )
  }

  const { done, total } = planProgress(todos)
  return (
    <div className="space-y-2.5">
      {total > 0 && (
        <div
          className="h-1 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-label="Plan progress"
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={done}
        >
          <div
            className="h-full rounded-full bg-emerald-500 transition-all"
            style={{ width: `${(done / total) * 100}%` }}
          />
        </div>
      )}
      <PlanTodoList todos={todos} />
    </div>
  )
}
