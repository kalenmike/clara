import { useState, type FormEvent } from 'react'
import { toast } from '@clara/ui/components/sonner'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Text } from '@clara/ui/components/typography'
import { DeviceFolderInput } from '@/components/spaces/device-folder-input'
import type { ProjectFolder } from '@/features/projects/project-devices'
import { projectLabel } from '@/features/projects/project-locations'
import { useRelinkProject } from '@/features/spaces/use-spaces'
import { errorCode } from '@/lib/error-code'
import { SpinnerIcon } from '@phosphor-icons/react'

/** Point a project at its folder's new place on one device. */
export function RelinkProjectDialog({
  folder,
  onClose,
}: {
  folder: ProjectFolder
  onClose: () => void
}) {
  const relink = useRelinkProject(folder.project.spaceID)
  const [directory, setDirectory] = useState(folder.directory)
  const [error, setError] = useState<string | null>(null)
  const [mismatch, setMismatch] = useState(false)
  const next = directory.trim()

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    relink.mutate(
      {
        projectID: folder.project.id,
        hostID: folder.hostID,
        from: folder.directory,
        directory: next,
        ...(mismatch ? { force: true } : {}),
      },
      {
        onSuccess: () => {
          toast.success(`Relinked ${projectLabel(folder.project)}`)
          onClose()
        },
        onError: (cause) => {
          const different = errorCode(cause) === 'repository_mismatch'
          setMismatch(different)
          setError(
            different
              ? 'That folder holds a different repository. Relink only if you meant to change it.'
              : cause instanceof Error
                ? cause.message
                : 'Could not relink the folder'
          )
        },
      }
    )
  }

  return (
    <Dialog open onOpenChange={(open) => (open || relink.isPending ? undefined : onClose())}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              Relink {projectLabel(folder.project)} on {folder.deviceName}
            </DialogTitle>
            <DialogDescription>
              Choose where the folder is now. The project keeps its threads, history, and settings.
              Clara does not move any files.
            </DialogDescription>
          </DialogHeader>
          <DeviceFolderInput
            id="relink-directory"
            hostID={folder.hostID}
            value={directory}
            onChange={(value) => {
              setDirectory(value)
              setMismatch(false)
              setError(null)
            }}
          />
          {error && (
            <Text role="alert" variant="caption" tone="destructive">
              {error}
            </Text>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={relink.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={!next || next === folder.directory || relink.isPending}>
              {relink.isPending && <SpinnerIcon className="size-4 animate-spin" />}
              {mismatch ? 'Relink anyway' : 'Relink'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
