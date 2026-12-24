import type { ClaraProject } from '@clara/api-contract'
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
  isLocationStartable,
  type LocationDirectory,
} from '@/features/projects/project-locations'
import { SpinnerIcon, PlusIcon } from '@phosphor-icons/react'

type NewThreadMenuProps = {
  directories: LocationDirectory[]
  projects: readonly ClaraProject[]
  noun: string
  disabled: boolean
  pending: boolean
  onChoose: (directory: LocationDirectory) => void
}

/**
 * The New thread action. One directory starts immediately; several open a menu
 * that keeps each row short and moves the full path and harness state into a
 * hover popup.
 */
export function NewThreadMenu({
  directories,
  projects,
  noun,
  disabled,
  pending,
  onChoose,
}: NewThreadMenuProps) {
  const noStartableDirectory = directories.every(
    (directory) => !directory.locations.some(isLocationStartable)
  )
  const blocked = disabled || noStartableDirectory || pending
  const icon = pending ? (
    <SpinnerIcon className="size-4 animate-spin" />
  ) : (
    <PlusIcon className="size-4" />
  )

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
          <NewThreadDirectoryItem
            key={directory.key}
            directory={directory}
            name={directoryDisplayName(directory, projects)}
            onChoose={onChoose}
          />
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function NewThreadDirectoryItem({
  directory,
  name,
  onChoose,
}: {
  directory: LocationDirectory
  name: string
  onChoose: (directory: LocationDirectory) => void
}) {
  const startable = directory.locations.some(isLocationStartable)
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
            {directory.locations.map((location) => {
              const host = harnessHostSummary(location.harnessHost)
              const state = location.online ? 'Online' : 'Offline'
              const label = [location.harnessLabel, host, state].filter(Boolean).join(' · ')
              return (
                <span
                  key={location.id}
                  role="img"
                  aria-label={label}
                  className={cn('inline-flex', !location.online && 'opacity-40 grayscale')}
                >
                  <HarnessIcon kind={location.harnessKind} className="size-4" />
                </span>
              )
            })}
          </div>
          <p className="break-all font-mono text-[10px] leading-relaxed text-muted-foreground">
            {directory.directory}
          </p>
        </div>
      </TooltipContent>
    </Tooltip>
  )
}
