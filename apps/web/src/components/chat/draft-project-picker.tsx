import type { ClaraProjectLocation, ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { Text } from '@clara/ui/components/typography'
import { cn } from '@clara/ui/lib/utils'
import { describeStartFallback } from '@/features/projects/new-thread-target'
import { folderLocation, projectFolders } from '@/features/projects/project-devices'
import { projectLabel, threadLocation } from '@/features/projects/project-locations'
import { settleStart } from '@/features/projects/settle-start'
import { useStartFallback } from '@/features/projects/start-fallback-store'
import { useSpace } from '@/features/spaces/use-spaces'
import { readLastLocation } from '@/lib/storage'
import { CheckIcon, FolderIcon, WarningIcon } from '@phosphor-icons/react'

/**
 * The project and device an unsent draft will run in. It stands out when New
 * thread could not open where the person last worked, until they choose a
 * project or send.
 */
export function DraftProjectPicker({
  thread,
  onSwitch,
}: {
  thread: ClaraThread
  onSwitch: (location: ClaraProjectLocation) => void
}) {
  const { space } = useSpace(thread.spaceID)
  const fallback = useStartFallback(thread.id)
  const project = space?.projects.find((item) => item.id === thread.projectID)
  if (!space || !project) return null

  const current = threadLocation(thread, project.locations)
  const folders = space.projects.flatMap((item) => projectFolders(space, item))
  const currentFolder = folders.find((folder) =>
    folder.locations.some((location) => location.id === current?.id)
  )
  const severalDevices = new Set(folders.map((folder) => folder.hostID)).size > 1
  const label = [projectLabel(project), severalDevices ? currentFolder?.deviceName : undefined]
    .filter(Boolean)
    .join(' · ')
  const notice = fallback ? describeStartFallback(fallback) : undefined
  const Icon = fallback ? WarningIcon : FolderIcon

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={notice ? `Project: ${label}. ${notice}` : `Project: ${label}`}
          title={notice ?? `This draft starts in ${label}`}
          className={cn(
            'relative h-full w-10 shrink-0 justify-center gap-0 rounded-none rounded-l-[inherit] px-0 focus-visible:z-10 md:w-auto md:max-w-48 md:min-w-0 md:shrink md:justify-start md:gap-1.5 md:px-2.5',
            fallback &&
              'bg-amber-500/10 text-amber-700 hover:text-amber-700 dark:text-amber-400 dark:hover:text-amber-400'
          )}
        >
          <Icon
            className={cn('size-3.5 shrink-0 max-md:size-5', !fallback && 'text-muted-foreground')}
          />
          <Text as="span" variant="caption" weight="medium" className="truncate max-md:sr-only">
            {label}
          </Text>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-80 w-72 overflow-y-auto">
        {notice ? (
          <Text as="p" variant="caption" className="px-2 py-1.5 text-amber-700 dark:text-amber-400">
            {notice}
          </Text>
        ) : (
          <DropdownMenuLabel>Start this draft in</DropdownMenuLabel>
        )}
        <DropdownMenuSeparator />
        {folders.map((folder) => {
          const active = folder === currentFolder
          const target = folderLocation(folder, {
            harnessID: thread.harnessID,
            lastLocationID: readLastLocation(folder.project.id),
          })
          const missing = folder.locations.every((location) => location.missing)
          return (
            <DropdownMenuItem
              key={folder.key}
              disabled={!active && !target}
              onSelect={() => {
                if (active) settleStart(thread, current?.id)
                else if (target) onSwitch(target)
              }}
              className="gap-2 max-md:min-h-11"
            >
              <span className="min-w-0 flex-1">
                <Text as="span" variant="caption" weight="medium" className="block truncate">
                  {projectLabel(folder.project)}
                </Text>
                <Text
                  as="span"
                  variant="micro"
                  tone="muted"
                  className="block truncate"
                  title={folder.directory}
                >
                  {folder.deviceName} · {folder.directory}
                </Text>
              </span>
              {!target && (
                <Text as="span" variant="micro" tone="muted" className="shrink-0">
                  {missing ? 'Folder missing' : 'Offline'}
                </Text>
              )}
              {active && <CheckIcon className="size-3.5 shrink-0" aria-label="Current" />}
            </DropdownMenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
