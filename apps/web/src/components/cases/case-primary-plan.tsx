import { ListChecksIcon } from '@phosphor-icons/react'
import type { ClaraCaseDetail } from '@clara/api-contract'
import { PlanTodoList } from '@/components/chat/plan-todo-list'
import { CaseCompletion } from '@/components/cases/case-completion'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { casePrimaryThread } from '@/features/cases/case-presentation'

/** The primary thread's plan, as the hub snapshotted it. */
export function CasePrimaryPlan({ detail }: { detail: ClaraCaseDetail }) {
  const primary = casePrimaryThread(detail.threads)
  const completion = primary?.completion ?? detail.case.completion

  return (
    <Card className="py-4">
      <CardHeader className="px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle className="flex items-center gap-1.5 text-sm">
            <ListChecksIcon className="size-3.5 text-muted-foreground" />
            Primary plan
          </CardTitle>
          <CaseCompletion completion={completion} />
        </div>
        {primary && <p className="truncate text-[11px] text-muted-foreground">{primary.title}</p>}
      </CardHeader>
      <CardContent className="px-4">
        {!primary ? (
          <p className="text-xs text-muted-foreground">No primary plan.</p>
        ) : primary.todosUnavailable ? (
          <p className="text-xs text-muted-foreground">Plan unavailable.</p>
        ) : primary.todos && primary.todos.length > 0 ? (
          <PlanTodoList todos={primary.todos} />
        ) : (
          <p className="text-xs text-muted-foreground">No plan.</p>
        )}
      </CardContent>
    </Card>
  )
}
