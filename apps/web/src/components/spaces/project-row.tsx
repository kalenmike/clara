import type { ClaraSpace } from '@clara/api-contract'
import { ProjectActionsMenu } from '@/components/spaces/project-actions'
import { Badge } from '@clara/ui/components/badge'
import { Text } from '@clara/ui/components/typography'
import { otherDeviceNames, type ProjectFolder } from '@/features/projects/project-devices'
import { projectLabel } from '@/features/projects/project-locations'
import { cn } from '@clara/ui/lib/utils'
import { LinkSimpleIcon } from '@phosphor-icons/react'

/**
 * One project's folder on one device. The link mark names the other devices
 * that hold the project, and pointing at it highlights those rows.
 */
export function ProjectRow({
  space,
  folder,
  disabled,
  highlighted,
  onHighlight,
}: {
  space: ClaraSpace
  folder: ProjectFolder
  disabled: boolean
  highlighted: boolean
  onHighlight: (projectID: string | null) => void
}) {
  const { project, locations } = folder
  const vcs = locations.map((location) => location.vcs).find(Boolean)
  const missing = locations.some((location) => location.missing)
  const unresolved = !missing && locations.every((location) => !location.linked)
  const others = otherDeviceNames(space, folder)
  const linkLabel = `Also on ${others.join(', ')}`

  return (
    <div
      className={cn(
        'flex items-center gap-3 px-3 py-2 transition-colors',
        highlighted && 'state-selected'
      )}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <Text as="span" variant="body" weight="medium" className="truncate">
            {projectLabel(project)}
          </Text>
          {others.length > 0 && (
            <span
              role="img"
              tabIndex={0}
              aria-label={linkLabel}
              title={linkLabel}
              onPointerEnter={() => onHighlight(project.id)}
              onPointerLeave={() => onHighlight(null)}
              onFocus={() => onHighlight(project.id)}
              onBlur={() => onHighlight(null)}
              className="inline-flex rounded-control text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <LinkSimpleIcon className="size-3.5" />
            </span>
          )}
          {vcs && (
            <Badge
              variant="outline"
              size="micro"
              className="h-4 shrink-0 px-1 font-medium tracking-wide"
            >
              {vcs.toUpperCase()}
            </Badge>
          )}
          {space.defaultProjectID === project.id && (
            <Badge variant="secondary" size="micro">
              default
            </Badge>
          )}
          {missing && (
            <Badge variant="destructive" size="micro">
              Folder missing
            </Badge>
          )}
          {unresolved && (
            <Badge variant="secondary" size="micro">
              unresolved
            </Badge>
          )}
        </div>
        <Text
          variant="caption"
          font="mono"
          tone="muted"
          className="truncate"
          title={folder.directory}
        >
          {folder.directory}
        </Text>
      </div>
      <ProjectActionsMenu space={space} folder={folder} missing={missing} disabled={disabled} />
    </div>
  )
}
