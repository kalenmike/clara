import { useState } from 'react'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraProject, ClaraProjectDeleteResult, ClaraSpace } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { MoveProjectDialog } from '@/components/spaces/move-project-dialog'
import { RelinkProjectDialog } from '@/components/spaces/relink-project-dialog'
import { RenameProjectDialog } from '@/components/spaces/rename-project-dialog'
import { otherDeviceNames, type ProjectFolder } from '@/features/projects/project-devices'
import { moveTargets } from '@/features/projects/project-move'
import { harnessesKeepingThreads } from '@/features/projects/project-removal'
import { projectLabel } from '@/features/projects/project-locations'
import {
  useHarnesses,
  useRemoveProject,
  useRemoveProjectDevice,
  useSpaces,
  useUpdateProject,
  useUpdateSpace,
} from '@/features/spaces/use-spaces'
import {
  ArrowRightIcon,
  DesktopIcon,
  DotsThreeOutlineIcon,
  FolderOpenIcon,
  PencilIcon,
  PlugsIcon,
  SpinnerIcon,
  StarIcon,
  TrashIcon,
} from '@phosphor-icons/react'

type ProjectDialog = 'rename' | 'relink' | 'move' | 'device' | 'remove' | 'delete'

/** Every action on one project, and on its folder on this row's device. */
export function ProjectActionsMenu({
  space,
  folder,
  missing = false,
  disabled,
}: {
  space: ClaraSpace
  folder: ProjectFolder
  /** The folder is gone, so relinking is offered beside the menu too. */
  missing?: boolean
  disabled?: boolean
}) {
  const { project } = folder
  const [dialog, setDialog] = useState<ProjectDialog | null>(null)
  const updateSpace = useUpdateSpace(space.id)
  const updateProject = useUpdateProject(space.id)
  const targets = moveTargets(useSpaces().data, project)
  const label = projectLabel(project)
  const close = () => setDialog(null)
  const failed = () => toast.error('Could not save the default')
  const severalDevices = otherDeviceNames(space, folder).length > 0
  const isDefaultDevice = folder.locations.some((item) => item.id === project.defaultLocationID)
  const preferred = folder.locations.find((item) => item.linked) ?? folder.locations[0]

  return (
    <>
      {missing && (
        <Button
          variant="outline"
          size="sm"
          className="max-md:h-11"
          disabled={disabled}
          onClick={() => setDialog('relink')}
        >
          Relink
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground max-md:size-11"
            disabled={disabled}
            aria-label={`Actions for ${label} on ${folder.deviceName}`}
          >
            <DotsThreeOutlineIcon className="size-4 max-md:size-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem onSelect={() => setDialog('rename')}>
            <PencilIcon className="size-3.5" /> Rename…
          </DropdownMenuItem>
          {space.defaultProjectID !== project.id && (
            <DropdownMenuItem
              onSelect={() =>
                updateSpace.mutate({ defaultProjectID: project.id }, { onError: failed })
              }
            >
              <StarIcon className="size-3.5" /> Make Space default
            </DropdownMenuItem>
          )}
          {severalDevices && !isDefaultDevice && preferred && (
            <DropdownMenuItem
              onSelect={() =>
                updateProject.mutate(
                  { projectID: project.id, defaultLocationID: preferred.id },
                  { onError: failed }
                )
              }
            >
              <DesktopIcon className="size-3.5" /> Use this device by default
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => setDialog('relink')}>
            <FolderOpenIcon className="size-3.5" /> Relink folder…
          </DropdownMenuItem>
          {targets.length > 0 && (
            <DropdownMenuItem onSelect={() => setDialog('move')}>
              <ArrowRightIcon className="size-3.5" /> Move to another Space…
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          {severalDevices && (
            <DropdownMenuItem onSelect={() => setDialog('device')}>
              <PlugsIcon className="size-3.5" /> Remove from {folder.deviceName}…
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => setDialog('remove')}>
            <PlugsIcon className="size-3.5" />{' '}
            {severalDevices ? 'Remove entire project…' : 'Remove from Clara…'}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog('delete')}>
            <TrashIcon className="size-3.5" /> Delete project and threads…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {dialog === 'rename' && <RenameProjectDialog project={project} onClose={close} />}
      {dialog === 'relink' && <RelinkProjectDialog folder={folder} onClose={close} />}
      {dialog === 'move' && (
        <MoveProjectDialog project={project} source={space} targets={targets} onClose={close} />
      )}
      {dialog === 'device' && <RemoveFromDeviceDialog folder={folder} onClose={close} />}
      {(dialog === 'remove' || dialog === 'delete') && (
        <RemoveProjectDialog project={project} erase={dialog === 'delete'} onClose={close} />
      )}
    </>
  )
}

function RemoveFromDeviceDialog({
  folder,
  onClose,
}: {
  folder: ProjectFolder
  onClose: () => void
}) {
  const { project, hostID, deviceName } = folder
  const remove = useRemoveProjectDevice(project.spaceID)
  return (
    <ConfirmDialog
      title={`Remove ${projectLabel(project)} from ${deviceName}?`}
      action="Remove from device"
      pending={remove.isPending}
      onConfirm={() =>
        remove.mutate(
          { projectID: project.id, hostID },
          {
            onSuccess: () => {
              toast.success(`Removed from ${deviceName}`)
              onClose()
            },
            onError: () => toast.error('Could not remove the project from this device'),
          }
        )
      }
      onClose={onClose}
    >
      Clara unlinks the project on {deviceName} and keeps it on its other devices. Harness threads
      and files on disk are not touched.
    </ConfirmDialog>
  )
}

function RemoveProjectDialog({
  project,
  erase,
  onClose,
}: {
  project: ClaraProject
  /** Also erase threads and retained history instead of only unlinking. */
  erase: boolean
  onClose: () => void
}) {
  const harnesses = useHarnesses()
  const remove = useRemoveProject(project.spaceID)
  const label = projectLabel(project)
  const confirm = () =>
    remove.mutate(
      { projectID: project.id, mode: erase ? 'propagate' : 'disconnect' },
      {
        onSuccess: (result) => {
          reportRemoval(label, erase, result)
          onClose()
        },
        onError: () => toast.error(`Could not ${erase ? 'delete' : 'remove'} the project`),
      }
    )
  const kept = erase ? harnessesKeepingThreads(project, harnesses.data) : []

  return (
    <ConfirmDialog
      title={erase ? `Delete ${label} and its threads?` : `Remove ${label} from Clara?`}
      action={erase ? 'Delete project' : 'Remove from Clara'}
      pending={remove.isPending}
      onConfirm={confirm}
      onClose={onClose}
    >
      {erase
        ? 'This permanently deletes the project, its Cases, and all of its thread history saved in Clara, and asks each harness to delete its own threads. Work shared with another Space is kept. Files on disk are not touched.'
        : 'Clara unlinks the project from this Space and permanently deletes its Cases here. To keep them, use Move to another Space instead. Harness threads, saved history, files on disk, and the same project in other Spaces are not touched.'}
      {kept.length > 0 && (
        <span className="mt-2 block">
          {kept.join(', ')} cannot delete threads right now, so the copies stored by{' '}
          {kept.length === 1 ? 'that harness' : 'those harnesses'} will remain.
        </span>
      )}
    </ConfirmDialog>
  )
}

function reportRemoval(label: string, erase: boolean, result: ClaraProjectDeleteResult) {
  const title = `${erase ? 'Deleted' : 'Removed'} ${label}`
  const kept = result.harnesses.filter((harness) => !harness.ok).map((harness) => harness.label)
  const notes = [
    kept.length > 0 ? `${kept.join(', ')} kept its own copy of the threads.` : '',
    result.history.failed > 0
      ? 'Some saved history could not be erased yet; the hub retries when it restarts.'
      : '',
  ].filter(Boolean)
  if (notes.length > 0) toast.warning(title, { description: notes.join(' ') })
  else toast.success(title)
}

function ConfirmDialog({
  title,
  action,
  pending,
  onConfirm,
  onClose,
  children,
}: {
  title: string
  action: string
  pending: boolean
  onConfirm: () => void
  onClose: () => void
  children: React.ReactNode
}) {
  return (
    <Dialog open onOpenChange={(open) => (open || pending ? undefined : onClose())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{children}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onConfirm} disabled={pending}>
            {pending && <SpinnerIcon className="size-4 animate-spin" />}
            {action}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
