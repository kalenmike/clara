import { MoreHorizontal, Trash2 } from 'lucide-react'
import type { ClaraProjectWorkspace } from '@clara/api-contract'
import { HarnessIcon } from '@/components/harness/harness-icon'
import { harnessHostSummary } from '@clara/shared-types'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import {
  directoryDisplayName,
  directoryMachineLabels,
  directoryVcsLabel,
  type WorkspaceDirectory,
} from '@/features/projects/project-workspaces'
import { cn } from '@clara/ui/lib/utils'

/**
 * One directory row in the project settings. A directory can hold several
 * harness workspaces, so the row shows every harness mark and removes one link
 * at a time.
 */
export function WorkspaceRow({
  directory,
  disabled,
  onRemove,
}: {
  directory: WorkspaceDirectory
  disabled: boolean
  onRemove: (workspace: ClaraProjectWorkspace) => void
}) {
  const name = directoryDisplayName(directory)
  const vcs = directoryVcsLabel(directory)
  const machines = directoryMachineLabels(directory)
  const anyOnline = directory.workspaces.some((workspace) => workspace.online)
  const anyUnlinked = directory.workspaces.some((workspace) => !workspace.linked)
  const single = directory.workspaces.length === 1 ? directory.workspaces[0] : undefined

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
              {vcs}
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
          title={directory.directory}
        >
          {directory.directory}
        </p>
        {machines.length > 0 && (
          <p className="truncate text-[11px] text-muted-foreground" title="Machine">
            {machines.join(' · ')}
          </p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-1">
        <div className="flex items-center gap-1.5 pt-0.5">
          {directory.workspaces.map((workspace) => {
            const host = harnessHostSummary(workspace.harnessHost)
            const detail = [
              workspace.harnessLabel || workspace.harnessKind,
              host,
              workspace.online ? 'online' : 'offline',
              workspace.linked ? undefined : 'unresolved',
            ]
              .filter(Boolean)
              .join(' · ')
            return (
              <span
                key={workspace.id}
                role="img"
                aria-label={detail}
                title={detail}
                className={cn('inline-flex', !workspace.online && 'opacity-40 grayscale')}
              >
                <HarnessIcon kind={workspace.harnessKind} className="size-4" />
              </span>
            )
          })}
        </div>
        {single ? (
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground hover:text-destructive max-md:size-11"
            disabled={disabled}
            onClick={() => onRemove(single)}
            aria-label="Remove workspace"
            title="Remove workspace from Clara"
          >
            <Trash2 className="size-3.5" />
          </Button>
        ) : (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 text-muted-foreground hover:text-destructive max-md:size-11"
                disabled={disabled}
                aria-label="Remove a workspace"
                title="Remove a workspace from Clara"
              >
                <MoreHorizontal className="size-3.5" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Remove from Clara</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {directory.workspaces.map((workspace) => {
                const host = harnessHostSummary(workspace.harnessHost)
                return (
                  <DropdownMenuItem key={workspace.id} onSelect={() => onRemove(workspace)}>
                    {[workspace.harnessLabel || workspace.harnessKind, host]
                      .filter(Boolean)
                      .join(' · ')}
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
    </div>
  )
}
