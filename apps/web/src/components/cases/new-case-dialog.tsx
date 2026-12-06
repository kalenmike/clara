import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { FolderPlusIcon, SpinnerIcon } from '@phosphor-icons/react'
import type { ClaraSpace } from '@clara/api-contract'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@clara/ui/components/select'
import { Textarea } from '@clara/ui/components/textarea'
import { caseCreateInput } from '@/features/cases/case-actions'
import { caseDetailPath } from '@/features/cases/case-presentation'
import { useCreateCase } from '@/features/cases/use-cases'
import { projectLabel } from '@/features/projects/project-locations'
import { spaceLabel } from '@/features/spaces/space-list'
import { errorMessage } from '@/lib/errors'

export function NewCaseDialog({
  open,
  onOpenChange,
  space,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  space: ClaraSpace | null
}) {
  const navigate = useNavigate()
  const create = useCreateCase()
  const [projectID, setProjectID] = useState('')
  const [title, setTitle] = useState('')
  const [notes, setNotes] = useState('')

  useEffect(() => {
    if (open) {
      setProjectID('')
      setTitle('')
      setNotes('')
      create.reset()
    }
    // `create` is recreated each render; reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const projects = space?.projects ?? []
  const canSubmit = Boolean(space && projectID) && !create.isPending

  const submit = () => {
    if (!space || !projectID) return
    create.mutate(caseCreateInput(space.id, projectID, title, notes), {
      onSuccess: (detail) => {
        toast.success('Case created')
        onOpenChange(false)
        navigate(caseDetailPath(detail.case.id))
      },
      onError: (cause) =>
        toast.error('Could not create the Case', { description: errorMessage(cause) }),
    })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderPlusIcon className="size-4" /> New case
          </DialogTitle>
          <DialogDescription>
            Create a draft Case for the active Space. Starting a thread later turns it into tracked
            work.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Space</Label>
            <div className="rounded-lg border bg-muted/40 px-2.5 py-2 text-sm">
              {space ? spaceLabel(space) : 'No active Space'}
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="new-case-project">Project</Label>
            <Select value={projectID} onValueChange={setProjectID} disabled={projects.length === 0}>
              <SelectTrigger id="new-case-project" className="w-full">
                <SelectValue placeholder="Choose a project" />
              </SelectTrigger>
              <SelectContent>
                {projects.map((project) => (
                  <SelectItem key={project.id} value={project.id}>
                    {projectLabel(project)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {projects.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Add a project to this Space before creating a Case.
              </p>
            )}
          </div>

          <div className="space-y-2">
            <Label htmlFor="new-case-title">Title</Label>
            <Input
              id="new-case-title"
              value={title}
              autoFocus
              placeholder="Untitled case"
              onChange={(event) => setTitle(event.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="new-case-notes">Notes</Label>
            <Textarea
              id="new-case-notes"
              value={notes}
              rows={4}
              placeholder="What should the first thread know?"
              onChange={(event) => setNotes(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Notes start as unsent composer text when you start the thread.
            </p>
          </div>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={create.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!canSubmit}>
            {create.isPending && <SpinnerIcon className="size-4 animate-spin" />}
            Create case
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
