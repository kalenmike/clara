import { useState } from 'react'
import { useNavigate } from 'react-router'

import { toast } from '@clara/ui/components/sonner'
import type {
  ClaraSpace,
  ClaraSpaceArchiveResult,
  ClaraSpaceDeleteResult,
  ClaraSpaceHarnessResult,
} from '@clara/api-contract'
import { AddProjectDialog } from '@/components/spaces/add-project-dialog'
import { RenameSpaceDialog } from '@/components/spaces/rename-space-dialog'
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
import { spaceLabel } from '@/features/spaces/space-list'
import { useArchiveSpace, useDeleteSpace } from '@/features/spaces/use-spaces'
import { SETTINGS_SPACES_PATH } from '@/lib/routes'
import {
  ArchiveIcon,
  FolderPlusIcon,
  SpinnerIcon,
  DotsThreeOutlineIcon,
  PencilIcon,
  TrashIcon,
  PlugsIcon,
} from '@phosphor-icons/react'

type SpaceDialog = 'archive' | 'unarchive' | 'delete' | 'disconnect'

export function SpaceActionsMenu({
  space,
  onDeleted,
}: {
  space: ClaraSpace
  onDeleted?: () => void
}) {
  const navigate = useNavigate()
  const archive = useArchiveSpace(space.id)
  const remove = useDeleteSpace(space.id)
  const [renameOpen, setRenameOpen] = useState(false)
  const [projectOpen, setProjectOpen] = useState(false)
  const [dialog, setDialog] = useState<SpaceDialog | null>(null)
  const label = spaceLabel(space)
  const archived = space.time.archived !== undefined
  const pending = archive.isPending || remove.isPending

  const close = () => {
    if (!pending) setDialog(null)
  }

  const finishDelete = (harnesses: ClaraSpaceHarnessResult[], keptHarnesses: boolean) => {
    const failed = harnesses.filter((item) => !item.ok)
    if (keptHarnesses && failed.length > 0) {
      toast.warning(`Removed ${label}`, {
        description: `${failed.length} harness${failed.length === 1 ? '' : 'es'} could not be reached; their data was left untouched.`,
      })
    } else {
      toast.success(`Removed ${label}`)
    }
    setDialog(null)
    if (onDeleted) onDeleted()
    else navigate(SETTINGS_SPACES_PATH)
  }

  const confirm = () => {
    if (dialog === 'archive' || dialog === 'unarchive') {
      const next = dialog === 'archive'
      archive.mutate(next, {
        onSuccess: (result: ClaraSpaceArchiveResult) => {
          const failed = result.harnesses.filter((item) => !item.ok)
          toast.success(next ? `Archived ${label}` : `Restored ${label}`, {
            ...(failed.length > 0
              ? {
                  description: `${failed.length} harness${failed.length === 1 ? '' : 'es'} reported a problem.`,
                }
              : {}),
          })
          setDialog(null)
        },
        onError: () => toast.error('Could not change the space archive state'),
      })
      return
    }

    if (dialog === 'delete') {
      remove.mutate('propagate', {
        onSuccess: (result: ClaraSpaceDeleteResult) => finishDelete(result.harnesses, true),
        onError: () => toast.error('Could not delete the space'),
      })
      return
    }

    remove.mutate('disconnect', {
      onSuccess: (result: ClaraSpaceDeleteResult) => finishDelete(result.harnesses, false),
      onError: () => toast.error('Could not remove the space from Clara'),
    })
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 max-md:size-11"
            aria-label={`Actions for ${label}`}
          >
            <DotsThreeOutlineIcon className="size-4 max-md:size-5" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem onSelect={() => setRenameOpen(true)}>
            <PencilIcon className="size-3.5" /> Rename space
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!space.devices?.length}
            title={space.devices?.length ? undefined : 'Add a device to this Space first'}
            onSelect={() => setProjectOpen(true)}
          >
            <FolderPlusIcon className="size-3.5" /> Add project
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setDialog(archived ? 'unarchive' : 'archive')}>
            {archived ? <ArchiveIcon className="size-3.5" /> : <ArchiveIcon className="size-3.5" />}
            {archived ? 'Restore space' : 'Archive space'}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog('delete')}>
            <TrashIcon className="size-3.5" /> Delete space…
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => setDialog('disconnect')}>
            <PlugsIcon className="size-3.5" /> Remove from Clara…
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <RenameSpaceDialog space={space} open={renameOpen} onOpenChange={setRenameOpen} />
      {projectOpen && <AddProjectDialog space={space} onClose={() => setProjectOpen(false)} />}

      <Dialog open={dialog !== null} onOpenChange={(open) => (open ? undefined : close())}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{dialogTitle(dialog, label)}</DialogTitle>
            <DialogDescription>{dialogDescription(dialog, label)}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={pending}>
              Cancel
            </Button>
            <Button
              variant={dialog === 'delete' || dialog === 'disconnect' ? 'destructive' : 'default'}
              onClick={confirm}
              disabled={pending}
            >
              {pending && <SpinnerIcon className="size-4 animate-spin" />}
              {dialogAction(dialog, archived)}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function dialogTitle(dialog: SpaceDialog | null, label: string): string {
  switch (dialog) {
    case 'archive':
      return `Archive ${label}?`
    case 'unarchive':
      return `Restore ${label}?`
    case 'delete':
      return `Delete ${label}?`
    case 'disconnect':
      return `Remove ${label} from Clara?`
    default:
      return ''
  }
}

function dialogDescription(dialog: SpaceDialog | null, label: string): string {
  switch (dialog) {
    case 'archive':
      return `Clara hides ${label} and asks every linked harness to archive its project data. For the included OpenCode adapter this archives every thread in the linked project records.`
    case 'unarchive':
      return `Clara shows ${label} again and asks every linked harness to unarchive its project data.`
    case 'delete':
      return `Clara deletes ${label} and asks every linked harness to delete its project data. For the included OpenCode adapter this permanently deletes every thread in the linked project records; the harness project record may remain.`
    case 'disconnect':
      return `Clara removes ${label} and its project locations. Harness projects and threads stay untouched.`
    default:
      return ''
  }
}

function dialogAction(dialog: SpaceDialog | null, archived: boolean): string {
  if (dialog === 'unarchive') return 'Restore space'
  if (dialog === 'archive') return 'Archive space'
  if (dialog === 'delete') return 'Delete space'
  if (dialog === 'disconnect') return 'Remove from Clara'
  return archived ? 'Restore' : 'Confirm'
}
