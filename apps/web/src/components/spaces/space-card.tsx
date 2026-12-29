import { Link } from 'react-router'
import type { ClaraSpace } from '@clara/api-contract'
import { SpaceActionsMenu } from '@/components/spaces/space-actions'
import { SpaceAvatar } from '@/components/spaces/space-avatar'
import { Badge } from '@clara/ui/components/badge'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Text } from '@clara/ui/components/typography'
import { spaceLabel, spaceProjectSummary } from '@/features/spaces/space-list'
import { describePartialHarnesses, type SpaceStats } from '@/features/spaces/space-stats'
import { useSpaceStats } from '@/features/spaces/use-space-stats'
import { formatCount, formatRelativeTime } from '@/lib/format'
import { settingsSpacePath } from '@/lib/routes'
import { ActivityIcon } from '@phosphor-icons/react'

export function SpaceCard({ space }: { space: ClaraSpace }) {
  const statsQuery = useSpaceStats(space.id)
  const stats = statsQuery.data
  const label = spaceLabel(space)

  return (
    <Card className="group relative h-full gap-3 py-4 transition-colors hover:ring-foreground/25 focus-within:ring-foreground/25">
      <Link
        to={settingsSpacePath(space.id)}
        aria-label={`Open ${label}`}
        className="absolute inset-0 z-0 rounded-popover outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      <CardHeader className="pointer-events-none relative z-10 px-4">
        <div className="flex min-w-0 items-start gap-3">
          <SpaceAvatar space={space} size="sm" />
          <CardTitle variant="body" className="min-w-0 flex-1">
            <span className="min-w-0">
              <span className="line-clamp-1">{label}</span>
              <Text
                as="span"
                variant="caption"
                font="mono"
                tone="muted"
                className="mt-1 block truncate"
              >
                {spaceProjectSummary(space)}
              </Text>
            </span>
          </CardTitle>
        </div>
        <CardAction className="pointer-events-auto">
          <SpaceActionsMenu space={space} />
        </CardAction>
      </CardHeader>
      <CardContent className="pointer-events-none relative z-10 space-y-3 px-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {space.time.archived !== undefined && (
            <Badge variant="outline" size="micro">
              Archived
            </Badge>
          )}
          {statsQuery.isLoading ? (
            <>
              <Skeleton className="h-4 w-16" />
              <Skeleton className="h-4 w-20" />
            </>
          ) : statsQuery.isError || !stats ? (
            <Text as="span" variant="caption" tone="muted">
              Counts unavailable
            </Text>
          ) : (
            <>
              <Badge variant="secondary" size="micro">
                {formatCount(stats.active)} active
              </Badge>
              <Badge variant="outline" size="micro">
                {formatCount(stats.archived)} archived
              </Badge>
              <PartialBadge stats={stats} />
            </>
          )}
        </div>
        <Text
          as="div"
          variant="caption"
          tone="muted"
          className="flex items-center justify-between gap-3"
        >
          <span className="flex items-center gap-1.5">
            <ActivityIcon className="size-3.5" />
            {formatRelativeTime(space.time.active)}
          </span>
          <span
            title={stats?.truncated ? 'Counts are capped at the first 1000 threads' : undefined}
          >
            {stats
              ? `${formatCount(stats.total)}${stats.truncated ? '+' : ''} threads`
              : '— threads'}
          </span>
        </Text>
      </CardContent>
    </Card>
  )
}

function PartialBadge({ stats }: { stats: SpaceStats }) {
  if (!stats.partial) return null
  return (
    <Badge
      variant="outline"
      size="micro"
      className="text-muted-foreground"
      title={describePartialHarnesses(stats.harnesses)}
    >
      partial
    </Badge>
  )
}
