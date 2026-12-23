import type { ClaraProject } from '@clara/api-contract'
import { HarnessIcon } from '@/components/harness/harness-icon'
import { ProjectActionsMenu } from '@/components/spaces/project-actions'
import { harnessHostSummary } from '@clara/shared-types'
import { Badge } from '@clara/ui/components/badge'
import { projectLabel } from '@/features/projects/project-locations'
import { cn } from '@clara/ui/lib/utils'

/**
 * One project row under a space. A project is one directory grouped across
 * harnesses, so the row shows each location as a harness mark and keeps every
 * action in one menu.
 */
export function ProjectRow({ project, disabled }: { project: ClaraProject; disabled: boolean }) {
  const name = projectLabel(project)
  const vcs = project.locations.map((location) => location.vcs).find(Boolean)
  const anyOnline = project.locations.some((location) => location.online)
  const anyUnlinked = project.locations.some((location) => !location.linked)

  return (
    <div className="flex items-start gap-3 rounded-lg border px-3 py-2">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="truncate text-sm font-medium">{name}</span>
          {vcs && (
            <Badge
              variant="outline"
              className="h-4 shrink-0 px-1 text-[9px] font-medium tracking-wide"
            >
              {vcs.toUpperCase()}
            </Badge>
          )}
          {!anyOnline && (
            <Badge variant="secondary" className="text-[10px] text-muted-foreground">
              offline
            </Badge>
          )}
          {anyUnlinked && (
            <Badge variant="secondary" className="text-[10px]">
              unresolved
            </Badge>
          )}
        </div>
        <p
          className="truncate font-mono text-[11px] text-muted-foreground"
          title={project.canonical}
        >
          {project.canonical}
        </p>
        <p className="truncate text-[11px] text-muted-foreground" title="Harnesses">
          {project.locations
            .map((location) => location.harnessLabel || location.harnessID)
            .join(' · ')}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <div className="flex items-center gap-1.5 pt-0.5">
          {project.locations.map((location) => {
            const host = harnessHostSummary(location.harnessHost)
            const detail = [
              location.harnessLabel || location.harnessKind,
              host,
              location.online ? 'online' : 'offline',
              location.linked ? undefined : 'unresolved',
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <span
                key={location.id}
                role="img"
                aria-label={detail}
                title={detail}
                className={cn('inline-flex', !location.online && 'opacity-40 grayscale')}
              >
                <HarnessIcon kind={location.harnessKind} className="size-4" />
              </span>
            )
          })}
        </div>
        <ProjectActionsMenu project={project} disabled={disabled} />
      </div>
    </div>
  )
}
