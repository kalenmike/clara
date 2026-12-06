import { Link } from 'react-router'
import { ArrowUpRightIcon, ArrowSquareOutIcon, GitBranchIcon } from '@phosphor-icons/react'
import type { ClaraCaseSummary } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { CaseCompletion } from '@/components/cases/case-completion'
import { CaseStatusBadge } from '@/components/cases/case-status-badge'
import { caseDetailPath, caseThreadPath } from '@/features/cases/case-presentation'
import { formatRelativeTime } from '@/lib/format'

export function CaseListCard({
  item,
  spaceName,
  projectName,
}: {
  item: ClaraCaseSummary
  spaceName?: string
  projectName?: string
}) {
  const title = item.title.trim() || 'Untitled case'
  const threadPath = caseThreadPath(item.spaceID, item.threadID)
  const context = [spaceName, projectName ?? item.projectID].filter(Boolean)

  return (
    <Card className="h-full gap-3 py-4">
      <CardHeader className="px-4">
        <div className="flex items-start justify-between gap-2">
          <CaseStatusBadge status={item.status} />
          <span className="text-[10px] text-muted-foreground">
            updated {formatRelativeTime(item.updatedAt)}
          </span>
        </div>
        <CardTitle className="text-sm leading-snug">
          <Link
            to={caseDetailPath(item.id)}
            className="inline-flex items-start gap-1 hover:underline"
          >
            <span className="line-clamp-2">{title}</span>
            <ArrowUpRightIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          </Link>
        </CardTitle>
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
          {item.harnessID ? (
            <Badge variant="outline" className="max-w-[12rem] truncate text-[10px]">
              {item.harnessID}
            </Badge>
          ) : (
            <Badge variant="outline" className="text-[10px] text-muted-foreground">
              Not started
            </Badge>
          )}
          {context.length > 0 && <span className="truncate">{context.join(' · ')}</span>}
          {threadPath && (
            <Link
              to={threadPath}
              className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground"
            >
              <ArrowSquareOutIcon className="size-3" />
              Thread
            </Link>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-3 px-4">
        {item.summaryError ? (
          <p className="line-clamp-3 text-xs text-amber-600 dark:text-amber-400">
            Summary unavailable: {item.summaryError}
          </p>
        ) : item.summary ? (
          <p className="line-clamp-3 break-words text-xs leading-relaxed text-muted-foreground">
            {item.summary}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">No executive summary yet.</p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[11px]">
          <CaseCompletion completion={item.completion} />
          <span className="inline-flex items-center gap-1 text-muted-foreground">
            <GitBranchIcon className="size-3" />
            {subthreadLabel(item.subthreadCount)}
          </span>
        </div>
      </CardContent>
    </Card>
  )
}

function subthreadLabel(count: number): string {
  if (count === 0) return 'No subthreads'
  return count === 1 ? '1 subthread' : `${count} subthreads`
}
