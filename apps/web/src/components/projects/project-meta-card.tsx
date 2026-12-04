import type { ReactNode } from 'react'
import { Info } from 'lucide-react'
import type { ClaraProject } from '@clara/api-contract'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@clara/ui/components/card'
import type { ProjectStats } from '@/features/projects/project-stats'
import { useSessionWording } from '@/features/sessions/use-wording'
import { formatCount, formatDateTime } from '@/lib/format'
import { cn } from '@clara/ui/lib/utils'

export function ProjectMetaCard({
  project,
  stats,
  statsPending,
}: {
  project: ClaraProject
  stats: ProjectStats | undefined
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
          <Info className="size-4" /> Project details
        </CardTitle>
        <CardDescription>Stored in Clara for this project.</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-x-6 gap-y-4 sm:grid-cols-3">
        <InfoRow label="ID" mono>
          {project.id}
        </InfoRow>
        <InfoRow label="Created">{formatDateTime(project.time.created)}</InfoRow>
        <InfoRow label="Updated">{formatDateTime(project.time.updated)}</InfoRow>
        <InfoRow label="Active">{formatDateTime(project.time.active)}</InfoRow>
        <InfoRow label="Archived">
          {project.time.archived ? formatDateTime(project.time.archived) : 'Not archived'}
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
