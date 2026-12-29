import { Link } from 'react-router'
import { ArrowUpRightIcon, GitBranchIcon } from '@phosphor-icons/react'
import type { ClaraCaseSummary } from '@clara/api-contract'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { caseDetailPath, linkedThreadCountLabel } from '@/features/cases/case-presentation'
import { formatRelativeTime } from '@/lib/format'

export function CaseListCard({ item }: { item: ClaraCaseSummary }) {
  const name = item.name.trim() || 'Untitled case'
  const description = item.description.trim()

  return (
    <Card className="h-full gap-3 py-4">
      <CardHeader className="px-4">
        <div className="flex items-start justify-between gap-2">
          <CardTitle className="text-sm leading-snug">
            <Link
              to={caseDetailPath(item.id)}
              className="inline-flex items-start gap-1 hover:underline"
            >
              <span className="line-clamp-2">{name}</span>
              <ArrowUpRightIcon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
            </Link>
          </CardTitle>
          <span className="shrink-0 text-[10px] text-muted-foreground">
            updated {formatRelativeTime(item.updatedAt)}
          </span>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 px-4">
        {description ? (
          <p className="line-clamp-3 break-words text-xs leading-relaxed text-muted-foreground">
            {description}
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">No description.</p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <GitBranchIcon className="size-3" />
            {linkedThreadCountLabel(item.threadCount)}
          </span>
          {item.logCount > 0 && (
            <span>{item.logCount === 1 ? '1 log entry' : `${item.logCount} log entries`}</span>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
