import type { ReactNode } from 'react'
import { Info } from 'lucide-react'
import type { ClaraSpace } from '@clara/api-contract'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import type { SpaceStats } from '@/features/spaces/space-stats'
import { useSessionWording } from '@/features/sessions/use-wording'
import { formatCount, formatDateTime } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'

export function SpaceMetaCard({
  space,
  stats,
  statsPending,
}: {
  space: ClaraSpace
  stats: SpaceStats | undefined
  statsPending: boolean
}) {
  const { lowerPlural } = useSessionWording()
  const sessions = stats
    ? `${formatCount(stats.total)}${stats.truncated ? '+' : ''} ${lowerPlural}`
    : statsPending
      ? 'Loading…'
      : `— ${lowerPlural}`

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Info className="size-4" /> Space details
        </CardTitle>
        <CardDescription>Stored in Clara for this space.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
        <InfoRow label="ID" mono>
          {space.id}
        </InfoRow>
        <InfoRow label="Created">{formatDateTime(space.time.created)}</InfoRow>
        <InfoRow label="Updated">{formatDateTime(space.time.updated)}</InfoRow>
        <InfoRow label="Active">{formatDateTime(space.time.active)}</InfoRow>
        <InfoRow label="Archived">
          {space.time.archived ? formatDateTime(space.time.archived) : 'Not archived'}
        </InfoRow>
        <InfoRow label="Sessions">{sessions}</InfoRow>
      </CardContent>
    </Card>
  )
}

function InfoRow({
  label,
  mono,
  children,
}: {
  label: string
  mono?: boolean
  children: ReactNode
}) {
  return (
    <div className="min-w-0 space-y-1">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn('break-words text-sm', mono && 'font-mono text-xs')}>{children}</div>
    </div>
  )
}
