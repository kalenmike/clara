import { useState, type FormEvent } from 'react'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraProject } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { projectLabel } from '@/features/projects/project-locations'
import { useUpdateProject } from '@/features/spaces/use-spaces'
import { SpinnerIcon } from '@phosphor-icons/react'

/** Mounted only while open, so the field always starts from the saved name. */
export function RenameProjectDialog({
  project,
  onClose,
}: {
  project: ClaraProject
  onClose: () => void
}) {
  const [name, setName] = useState(project.name ?? '')
  const rename = useUpdateProject(project.spaceID)
  const fallback = projectLabel({ ...project, name: undefined })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    rename.mutate(
      { projectID: project.id, name: name.trim() },
      {
        onSuccess: () => {
          toast.success(name.trim() ? 'Project renamed' : 'Custom name cleared')
          onClose()
        },
        onError: () => toast.error('Could not rename the project'),
      }
    )
  }

  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onClose())}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Rename project</DialogTitle>
            <DialogDescription>
              This changes the name in Clara for every connected client. Leave it blank to use{' '}
              {fallback}.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label
              htmlFor={`project-name-${project.id}`}
              variant="caption"
              className="block font-medium text-foreground"
            >
              Project name
            </Label>
            <Input
              id={`project-name-${project.id}`}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={fallback}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={rename.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={rename.isPending}>
              {rename.isPending && <SpinnerIcon className="size-4 animate-spin" />}
              Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
