import { Badge } from '@clara/ui/components/badge'
import { Skeleton } from '@clara/ui/components/skeleton'
import { describePartialHarnesses, type SpaceStats } from '@/features/spaces/space-stats'
import { formatCount } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'

/** One line of thread counts. It keeps its height while they load. */
export function SpaceThreadCounts({
  stats,
  pending,
  className,
}: {
  stats: SpaceStats | undefined
  pending: boolean
  className?: string
}) {
  const capped = stats?.truncated ? '+' : ''
  return (
    <span className={cn('flex min-h-5 flex-wrap items-center gap-1.5 tabular-nums', className)}>
      {pending ? (
        <Skeleton className="h-3 w-32" />
      ) : !stats ? (
        'Counts unavailable'
      ) : (
        <>
          <span title={capped ? 'Counts are capped at the first 1000 threads' : undefined}>
            {formatCount(stats.active)}
            {capped} active · {formatCount(stats.archived)}
            {capped} archived
          </span>
          {stats.partial && (
            <Badge
              variant="outline"
              size="micro"
              className="text-muted-foreground"
              title={describePartialHarnesses(stats.harnesses)}
            >
              partial
            </Badge>
          )}
        </>
      )}
    </span>
  )
}
