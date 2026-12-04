import { Loader2, Plus } from 'lucide-react'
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
import { Tooltip, TooltipContent, TooltipTrigger } from '@clara/ui/components/tooltip'
import { cn } from '@clara/ui/lib/utils'
import { HarnessIcon } from '@/components/harness/harness-icon'
import {
  directoryDisplayName,
  directoryMachineLabels,
  directoryVcsLabel,
  isWorkspaceStartable,
  type WorkspaceDirectory,
} from '@/features/projects/project-workspaces'

type NewThreadMenuProps = {
  directories: WorkspaceDirectory[]
  noun: string
  disabled: boolean
  pending: boolean
  onChoose: (directory: WorkspaceDirectory) => void
}

/**
 * The New thread action. One directory starts immediately; several open a menu
 * that keeps each row short and moves the full path and harness state into a
 * hover popup.
 */
export function NewThreadMenu({
  directories,
  noun,
  disabled,
  pending,
  onChoose,
}: NewThreadMenuProps) {
  const noStartableDirectory = directories.every(
    (directory) => !directory.workspaces.some(isWorkspaceStartable)
  )
  const blocked = disabled || noStartableDirectory || pending
  const icon = pending ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />

  if (directories.length <= 1) {
    return (
      <Button
        size="icon"
        onClick={() => directories[0] && onChoose(directories[0])}
        disabled={blocked}
        title={`New ${noun}`}
        className="size-11 shrink-0 md:size-8"
      >
        {icon}
        <span className="sr-only">New {noun}</span>
      </Button>
    )
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size="icon"
          disabled={blocked}
          title={`New ${noun}`}
          className="size-11 shrink-0 md:size-8"
        >
          {icon}
          <span className="sr-only">New {noun}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuLabel>New {noun} in</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {directories.map((directory) => (
          <NewThreadDirectoryItem key={directory.key} directory={directory} onChoose={onChoose} />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function NewThreadDirectoryItem({
  directory,
  onChoose,
}: {
  directory: WorkspaceDirectory
  onChoose: (directory: WorkspaceDirectory) => void
}) {
  const startable = directory.workspaces.some(isWorkspaceStartable)
  const name = directoryDisplayName(directory)
  const vcs = directoryVcsLabel(directory)
  const machines = directoryMachineLabels(directory).join(' · ')

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="w-full">
          <DropdownMenuItem
            disabled={!startable}
            onSelect={() => onChoose(directory)}
            className="gap-2"
          >
            <span className="min-w-0 flex-1">
              <span className="flex min-w-0 items-center gap-1.5">
                <span className="truncate text-xs font-medium">{name}</span>
                {vcs && (
                  <Badge
                    variant="outline"
                    className="h-4 shrink-0 px-1 text-[9px] font-medium tracking-wide"
                  >
                    {vcs}
                  </Badge>
                )}
              </span>
              {machines && (
                <span className="block truncate text-[10px] text-muted-foreground">{machines}</span>
              )}
            </span>
            {!startable && <span className="text-[10px] text-muted-foreground">Offline</span>}
          </DropdownMenuItem>
        </div>
      </TooltipTrigger>
      <TooltipContent side="left" className="w-64 items-start">
        <div className="w-full space-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {directory.workspaces.map((workspace) => {
              const host = harnessHostSummary(workspace.harnessHost)
              const state = workspace.online ? 'Online' : 'Offline'
              const label = [workspace.harnessLabel, host, state].filter(Boolean).join(' · ')
              return (
                <span
                  key={workspace.id}
                  role="img"
                  aria-label={label}
                  title={label}
                  className={cn('inline-flex', !workspace.online && 'opacity-40 grayscale')}
                >
                  <HarnessIcon kind={workspace.harnessKind} className="size-4" />
                </span>
              )
            })}
          </div>
          <p className="break-all font-mono text-[10px] leading-relaxed text-background/80">
            {directory.directory}
          </p>
        </div>
      </TooltipContent>
    </Tooltip>
  )
}
