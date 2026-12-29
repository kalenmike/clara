import { useEffect, useState } from 'react'
import { toast } from '@clara/ui/components/sonner'
import { FolderPlusIcon, SpinnerIcon } from '@phosphor-icons/react'
import type { ClaraCaseDetail, ClaraCaseThreadRef, ClaraSpace } from '@clara/api-contract'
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
import { Textarea } from '@clara/ui/components/textarea'
import { Text } from '@clara/ui/components/typography'
import { caseCreateInput } from '@/features/cases/case-actions'
import { useCreateCase } from '@/features/cases/use-cases'
import { spaceLabel } from '@/features/spaces/space-list'
import { errorMessage } from '@/lib/errors'

export function NewCaseDialog({
  open,
  onOpenChange,
  space,
  initialThreads,
  onCreated,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  space: ClaraSpace | null
  initialThreads?: readonly ClaraCaseThreadRef[]
  onCreated?: (detail: ClaraCaseDetail) => void
}) {
  const create = useCreateCase()
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')

  useEffect(() => {
    if (open) {
      setName('')
      setDescription('')
      create.reset()
    }
    // `create` is recreated each render; reset only when the dialog opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  const canSubmit = Boolean(space && name.trim()) && !create.isPending

  const submit = () => {
    if (!space || !name.trim()) return
    create.mutate(caseCreateInput(space.id, name, description, initialThreads), {
      onSuccess: (detail) => {
        toast.success('Case created')
        onOpenChange(false)
        onCreated?.(detail)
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
            Create a Case for the active Space. A Case can start empty or collect linked threads and
            logs.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Space</Label>
            <Text
              as="div"
              variant="body"
              className="rounded-popover border bg-muted/40 px-2.5 py-2"
            >
              {space ? spaceLabel(space) : 'No active Space'}
            </Text>
          </div>

          <div className="space-y-2">
            <Label htmlFor="new-case-name">Name</Label>
            <Input
              id="new-case-name"
              value={name}
              autoFocus
              placeholder="Name this Case"
              onChange={(event) => setName(event.target.value)}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="new-case-description">Description</Label>
            <Textarea
              id="new-case-description"
              value={description}
              rows={3}
              placeholder="Optional context for this Case"
              onChange={(event) => setDescription(event.target.value)}
            />
          </div>

          {initialThreads && initialThreads.length > 0 && (
            <Text
              as="p"
              variant="caption"
              tone="muted"
              className="rounded-popover border border-dashed px-3 py-2"
            >
              {initialThreads.length === 1
                ? 'This thread will be added to the new Case.'
                : `These ${initialThreads.length} threads will be added to the new Case.`}
            </Text>
          )}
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
