import { Link } from 'react-router'
import { ArrowSquareOutIcon, PlayIcon } from '@phosphor-icons/react'
import type { ClaraCaseDetail } from '@clara/api-contract'
import { CaseCompletion } from '@/components/cases/case-completion'
import { CaseStatusBadge } from '@/components/cases/case-status-badge'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { caseThreadPath } from '@/features/cases/case-presentation'
import { formatRelativeTime } from '@/lib/format'

export function CaseDetailHeader({
  detail,
  spaceName,
  projectName,
  onStartThread,
  startThreadPending = false,
}: {
  detail: ClaraCaseDetail
  spaceName?: string
  projectName?: string
  /** Starts the Case's first thread. Required only for an unlinked draft. */
  onStartThread?: () => void
  startThreadPending?: boolean
}) {
  const item = detail.case
  const title = item.title.trim() || 'Untitled case'
  const threadPath = caseThreadPath(item.spaceID, item.threadID)

  return (
    <Card className="py-4">
      <CardHeader className="px-4">
        <div className="flex flex-wrap items-center gap-2">
          <CaseStatusBadge status={item.status} />
          <Badge variant="outline" className="text-[10px]">
            {item.stage}
          </Badge>
          <span className="ml-auto text-[11px] text-muted-foreground">
            updated {formatRelativeTime(item.updatedAt)}
          </span>
        </div>
        <CardTitle className="text-xl leading-snug">{title}</CardTitle>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          {item.harnessID ? (
            <Badge variant="outline" className="max-w-[14rem] truncate text-[10px]">
              {item.harnessID}
            </Badge>
          ) : (
            <Badge variant="outline" className="text-[10px] text-muted-foreground">
              Not started
            </Badge>
          )}
          {spaceName && <span>{spaceName}</span>}
          {(projectName ?? item.projectID) && (
            <span className="truncate">{projectName ?? item.projectID}</span>
          )}
        </div>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-3 px-4">
        <CaseCompletion completion={item.completion} />
        <span className="text-[11px] text-muted-foreground">
          {item.subthreadCount === 1 ? '1 subthread' : `${item.subthreadCount} subthreads`}
        </span>
        {threadPath ? (
          <Button asChild size="sm" variant="outline" className="ml-auto">
            <Link to={threadPath}>
              <ArrowSquareOutIcon className="size-3.5" />
              Open primary thread
            </Link>
          </Button>
        ) : item.threadID ? (
          <Button size="sm" variant="outline" className="ml-auto" disabled>
            <ArrowSquareOutIcon className="size-3.5" />
            Open primary thread
          </Button>
        ) : (
          <Button
            size="sm"
            className="ml-auto"
            onClick={onStartThread}
            disabled={!onStartThread || startThreadPending}
          >
            <PlayIcon className="size-3.5" />
            Start thread
          </Button>
        )}
      </CardContent>
    </Card>
  )
}
