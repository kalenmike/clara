import { Link, useLocation } from 'react-router'
import { ArrowUpRightIcon, GitBranchIcon } from '@phosphor-icons/react'
import type { ClaraCaseSummary } from '@clara/api-contract'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { Text, TextLink } from '@clara/ui/components/typography'
import { caseDetailPath, linkedThreadCountLabel } from '@/features/cases/case-presentation'
import { formatRelativeTime } from '@/lib/format'

export function CaseListCard({ item }: { item: ClaraCaseSummary }) {
  const location = useLocation()
  const name = item.name.trim() || 'Untitled case'
  const description = item.description.trim()

  return (
    <TextLink
      asChild
      variant="quiet"
      className="group block h-full rounded-popover text-foreground no-underline hover:no-underline outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Link to={caseDetailPath(item.id)} state={location.state}>
        <Card className="h-full gap-3 py-4 transition-colors group-hover:border-primary/40 group-hover:bg-accent/20">
          <CardHeader className="px-4">
            <div className="flex items-start justify-between gap-2">
              <CardTitle variant="body" className="leading-snug">
                <Text
                  as="span"
                  variant="inherit"
                  font="heading"
                  weight="medium"
                  className="inline-flex items-start gap-1 group-hover:underline"
                >
                  <span className="line-clamp-2">{name}</span>
                  <ArrowUpRightIcon
                    aria-hidden="true"
                    className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                  />
                </Text>
              </CardTitle>
              <Text as="span" variant="micro" tone="muted" className="shrink-0">
                updated {formatRelativeTime(item.updatedAt)}
              </Text>
            </div>
          </CardHeader>

          <CardContent className="space-y-3 px-4">
            {description ? (
              <Text
                as="p"
                variant="caption"
                tone="muted"
                className="line-clamp-3 break-words leading-relaxed"
              >
                {description}
              </Text>
            ) : (
              <Text as="p" variant="caption" tone="muted">
                No description.
              </Text>
            )}

            <Text
              as="div"
              variant="caption"
              tone="muted"
              className="flex flex-wrap items-center justify-between gap-2 border-t pt-3"
            >
              <span className="inline-flex items-center gap-1">
                <GitBranchIcon className="size-3" />
                {linkedThreadCountLabel(item.threadCount)}
              </span>
              {item.logCount > 0 && (
                <span>{item.logCount === 1 ? '1 log entry' : `${item.logCount} log entries`}</span>
              )}
            </Text>
          </CardContent>
        </Card>
      </Link>
    </TextLink>
  )
}
