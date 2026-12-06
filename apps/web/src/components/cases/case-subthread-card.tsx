import { Link } from 'react-router'
import { CaretDownIcon, ArrowSquareOutIcon, ListChecksIcon } from '@phosphor-icons/react'
import type { ClaraCaseThread } from '@clara/api-contract'
import { PlanTodoList } from '@/components/chat/plan-todo-list'
import { CaseCompletion } from '@/components/cases/case-completion'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@clara/ui/components/collapsible'
import { caseThreadPath } from '@/features/cases/case-presentation'
import { formatRelativeTime } from '@/lib/format'

export function CaseSubthreadCard({
  thread,
  spaceID,
}: {
  thread: ClaraCaseThread
  spaceID?: string
}) {
  const path = caseThreadPath(spaceID, thread.threadID)
  const title = thread.title.trim() || 'Untitled thread'

  return (
    <Card className="gap-3 py-4">
      <CardHeader className="px-4">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="min-w-0 text-sm leading-snug">
            <span className="line-clamp-2">{title}</span>
          </CardTitle>
          <CaseCompletion completion={thread.completion} showCount={false} />
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
          <Badge variant="outline" className="text-[10px]">
            {thread.role === 'related' ? 'Related thread' : 'Subthread'}
          </Badge>
          {thread.agent && (
            <Badge variant="secondary" className="text-[10px]">
              {thread.agent}
            </Badge>
          )}
          {thread.status && (
            <Badge variant="outline" className="text-[10px]">
              {thread.status}
            </Badge>
          )}
          {thread.archived && (
            <Badge variant="outline" className="text-[10px]">
              Archived
            </Badge>
          )}
          {thread.updatedAt && <span>updated {formatRelativeTime(thread.updatedAt)}</span>}
          {path && (
            <Link
              to={path}
              className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground"
            >
              <ArrowSquareOutIcon className="size-3" />
              Open in Chat
            </Link>
          )}
        </div>
      </CardHeader>

      <CardContent className="px-4">
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="group h-7 w-full justify-between px-0 text-[11px]"
            >
              <span className="flex items-center gap-1.5">
                <ListChecksIcon className="size-3.5 text-muted-foreground" />
                Plan
              </span>
              <CaretDownIcon className="size-3.5 text-muted-foreground transition-transform group-data-[state=open]:rotate-180" />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent className="pt-2">
            {thread.todosUnavailable ? (
              <p className="text-[11px] text-muted-foreground">Plan unavailable.</p>
            ) : thread.todos && thread.todos.length > 0 ? (
              <PlanTodoList todos={thread.todos} />
            ) : (
              <p className="text-[11px] text-muted-foreground">No plan.</p>
            )}
          </CollapsibleContent>
        </Collapsible>
      </CardContent>
    </Card>
  )
}
