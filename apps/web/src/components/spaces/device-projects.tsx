import { useState } from 'react'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraSpace } from '@clara/api-contract'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { cn } from '@clara/ui/lib/utils'
import { Text } from '@clara/ui/components/typography'
import { HarnessIcon } from '@/components/harness/harness-icon'
import { ProjectRow } from '@/components/spaces/project-row'
import type { DeviceProjects } from '@/features/projects/project-devices'
import { projectLabel } from '@/features/projects/project-locations'
import { useRemoveSpaceDevice } from '@/features/spaces/use-spaces'
import { FolderPlusIcon, SpinnerIcon, XIcon } from '@phosphor-icons/react'

const DEVICE_TYPE_LABELS = { local: 'Local', ssh: 'SSH', docker: 'Docker' } as const

/** One device of a space with the projects it holds. */
export function DeviceProjectsSection({
  space,
  group,
  disabled,
  highlightedID,
  onHighlight,
  onAddProject,
}: {
  space: ClaraSpace
  group: DeviceProjects
  disabled: boolean
  highlightedID: string | null
  onHighlight: (projectID: string | null) => void
  onAddProject: () => void
}) {
  const { device, folders } = group
  const [removing, setRemoving] = useState(false)

  return (
    <section aria-label={device.name} className="overflow-hidden rounded-popover border">
      <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-1.5">
        <span
          role="img"
          aria-label={device.online ? 'Online' : 'Offline'}
          title={device.online ? 'Online' : 'Offline'}
          className={cn(
            'size-2 shrink-0 rounded-full',
            device.online ? 'bg-emerald-500' : 'bg-muted-foreground/40'
          )}
        />
        <Text as="span" variant="body" weight="medium" className="truncate">
          {device.name}
        </Text>
        <Badge variant="outline" size="micro" className="shrink-0">
          {DEVICE_TYPE_LABELS[device.type]}
        </Badge>
        <span className="flex shrink-0 items-center gap-1">
          {device.harnesses.map((harness) => {
            const label = `${harness.label} · ${harness.online ? 'online' : 'offline'}`
            return (
              <span
                key={harness.harnessID}
                role="img"
                aria-label={label}
                title={label}
                className={cn('inline-flex', !harness.online && 'opacity-40 grayscale')}
              >
                <HarnessIcon kind={harness.kind} className="size-4" />
              </span>
            )
          })}
        </span>
        <span className="ml-auto flex shrink-0 items-center">
          <Button
            variant="ghost"
            size="sm"
            className="max-md:h-11"
            onClick={onAddProject}
            aria-label={`Add project on ${device.name}`}
          >
            <FolderPlusIcon className="size-3.5" /> Add project
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground max-md:size-11"
            onClick={() => setRemoving(true)}
            aria-label={`Remove ${device.name} from this Space`}
            title="Remove from this Space"
          >
            <XIcon className="size-3.5" />
          </Button>
        </span>
      </div>
      {folders.length === 0 ? (
        <Text variant="caption" tone="muted" className="px-3 py-2">
          No projects on this device yet.
        </Text>
      ) : (
        <div className="divide-y">
          {folders.map((folder) => (
            <ProjectRow
              key={folder.key}
              space={space}
              folder={folder}
              disabled={disabled}
              highlighted={highlightedID === folder.project.id}
              onHighlight={onHighlight}
            />
          ))}
        </div>
      )}
      {removing && (
        <RemoveDeviceDialog space={space} group={group} onClose={() => setRemoving(false)} />
      )}
    </section>
  )
}

function RemoveDeviceDialog({
  space,
  group: { device, folders },
  onClose,
}: {
  space: ClaraSpace
  group: DeviceProjects
  onClose: () => void
}) {
  const remove = useRemoveSpaceDevice(space.id)
  // A project with no other device leaves the Space, and its Cases go with it.
  const onlyHere = [...new Set(folders.map((folder) => folder.project))].filter((project) =>
    project.locations.every((location) =>
      folders.some((folder) => folder.locations.includes(location))
    )
  )
  return (
    <Dialog open onOpenChange={(open) => (open || remove.isPending ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Remove {device.name} from this Space?</DialogTitle>
          <DialogDescription>
            {folders.length === 0
              ? 'It has no projects here. You can add it again later.'
              : 'Its projects here are unlinked. Harness threads and files on disk are not touched.'}
          </DialogDescription>
        </DialogHeader>
        {onlyHere.length > 0 && (
          <Text tone="muted">
            {onlyHere.map(projectLabel).join(', ')} {onlyHere.length === 1 ? 'is' : 'are'} only on
            this device, so {onlyHere.length === 1 ? 'it leaves' : 'they leave'} the Space and{' '}
            {onlyHere.length === 1 ? 'its' : 'their'} Cases are deleted.
          </Text>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={remove.isPending}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={remove.isPending}
            onClick={() =>
              remove.mutate(device.hostID, {
                onSuccess: () => {
                  toast.success(`Removed ${device.name}`)
                  onClose()
                },
                onError: (error) =>
                  toast.error(error instanceof Error ? error.message : 'Could not remove it'),
              })
            }
          >
            {remove.isPending && <SpinnerIcon className="size-4 animate-spin" />}
            Remove device
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
