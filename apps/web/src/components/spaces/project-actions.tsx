import { useState } from 'react'
import { toast } from 'sonner'
import type {
  ClaraHarnessConnection,
  ClaraProject,
  ClaraProjectDeleteResult,
  ClaraProjectLocation,
} from '@clara/api-contract'
import { harnessHostSummary } from '@clara/shared-types'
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
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { HarnessIcon } from '@/components/harness/harness-icon'
import { EditProjectDialog } from '@/components/spaces/edit-project-dialog'
import { RenameProjectDialog } from '@/components/spaces/rename-project-dialog'
import { harnessSupports } from '@/features/harness/capabilities'
import { projectLabel } from '@/features/projects/project-locations'
import { useHarnesses, useRemoveLocation, useRemoveProject } from '@/features/spaces/use-spaces'
import {
  DotsThreeOutlineIcon,
  FolderOpenIcon,
  PencilIcon,
  PlugsIcon,
  SpinnerIcon,
  TrashIcon,
} from '@phosphor-icons/react'

type ProjectDialog =
  | { kind: 'rename' }
  | { kind: 'edit' }
  | { kind: 'location'; location: ClaraProjectLocation }
  | { kind: 'remove' }
  | { kind: 'delete' }

/** Every action on one project row, including removing a single harness. */
export function ProjectActionsMenu({
  project,
  disabled,
}: {
  project: ClaraProject
  disabled?: boolean
}) {
  const [dialog, setDialog] = useState<ProjectDialog | null>(null)
  const label = projectLabel(project)
  const close = () => setDialog(null)

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground max-md:size-11"
            disabled={disabled}
            aria-label={`Actions for ${label}`}
          >
            <DotsThreeOutlineIcon className="size-4 max-md:size-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-64">
          <DropdownMenuItem onSelect={() => setDialog({ kind: 'rename' })}>
            <PencilIcon className="size-3.5" /> Rename…
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog({ kind: 'edit' })}>
            <FolderOpenIcon className="size-3.5" /> Edit locations…
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {project.locations.length > 1 ? (
            <>
              <DropdownMenuLabel>Remove from Clara</DropdownMenuLabel>
              {project.locations.map((location) => (
                <DropdownMenuItem
                  key={location.id}
                  onSelect={() => setDialog({ kind: 'location', location })}
                >
                  <HarnessIcon kind={location.harnessKind} className="size-3.5" />
                  <span className="truncate">{locationName(location)}…</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuItem onSelect={() => setDialog({ kind: 'remove' })}>
                <PlugsIcon className="size-3.5" /> Entire project…
              </DropdownMenuItem>
            </>
          ) : (
            <DropdownMenuItem onSelect={() => setDialog({ kind: 'remove' })}>
              <PlugsIcon className="size-3.5" /> Remove from Clara…
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog({ kind: 'delete' })}>
            <TrashIcon className="size-3.5" /> Delete project and threads…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      {dialog?.kind === 'rename' && <RenameProjectDialog project={project} onClose={close} />}
      {dialog?.kind === 'edit' && <EditProjectDialog project={project} onClose={close} />}
      {dialog?.kind === 'location' && (
        <RemoveLocationDialog project={project} location={dialog.location} onClose={close} />
      )}
      {(dialog?.kind === 'remove' || dialog?.kind === 'delete') && (
        <RemoveProjectDialog project={project} erase={dialog.kind === 'delete'} onClose={close} />
      )}
    </>
  )
}

function locationName(location: ClaraProjectLocation): string {
  return [location.harnessLabel || location.harnessKind, harnessHostSummary(location.harnessHost)]
    .filter(Boolean)
    .join(' · ')
}

function RemoveLocationDialog({
  project,
  location,
  onClose,
}: {
  project: ClaraProject
  location: ClaraProjectLocation
  onClose: () => void
}) {
  const remove = useRemoveLocation(project.spaceID)
  const confirm = () =>
    remove.mutate(
      { projectID: project.id, locationID: location.id },
      {
        onSuccess: () => {
          toast.success('Location removed from Clara')
          onClose()
        },
        onError: () => toast.error('Could not remove the location'),
      }
    )
  return (
    <ConfirmDialog
      title={`Remove ${location.harnessLabel || location.harnessKind} from ${projectLabel(project)}?`}
      action="Remove location"
      pending={remove.isPending}
      onConfirm={confirm}
      onClose={onClose}
    >
      Clara unlinks {location.canonical ?? location.directory} on {locationName(location)}. The
      harness keeps its threads, and the project’s other harnesses stay linked.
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
        : 'Clara unlinks the project and deletes its Cases. Harness threads, saved history, and files on disk are not touched.'}
      {kept.length > 0 && (
        <span className="mt-2 block">
          {kept.join(', ')} cannot delete threads right now, so the copies stored by{' '}
          {kept.length === 1 ? 'that harness' : 'those harnesses'} will remain.
        </span>
      )}
    </ConfirmDialog>
  )
}

/** Harnesses that are offline or whose adapter cannot delete project threads. */
export function harnessesKeepingThreads(
  project: ClaraProject,
  harnesses: readonly ClaraHarnessConnection[] | undefined
): string[] {
  const names = new Map<string, string>()
  for (const location of project.locations) {
    const harness = harnesses?.find((item) => item.harnessID === location.harnessID)
    if (location.online && harnessSupports(harness, 'projects.delete')) continue
    names.set(location.harnessID, location.harnessLabel || location.harnessKind)
  }
  return [...names.values()]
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
