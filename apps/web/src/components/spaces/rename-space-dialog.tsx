import { useEffect, useState, type FormEvent } from 'react'
import { toast } from '@clara/ui/components/sonner'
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
import { spaceLabel } from '@/features/spaces/space-list'
import { useUpdateSpace } from '@/features/spaces/use-spaces'
import { SpinnerIcon } from '@phosphor-icons/react'

export function RenameSpaceDialog({
  space,
  open,
  onOpenChange,
}: {
  space: ClaraSpace
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [name, setName] = useState(space.name ?? '')
  const rename = useUpdateSpace(space.id)

  useEffect(() => {
    if (open) setName(space.name ?? '')
  }, [open, space.name])

  const submit = (event: FormEvent) => {
    event.preventDefault()
    const value = name.trim()
    if (!value) return
    rename.mutate(
      { name: value },
      {
        onSuccess: () => {
          toast.success('Space renamed')
          onOpenChange(false)
        },
        onError: () => toast.error('Could not rename the space'),
      }
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Rename space</DialogTitle>
            <DialogDescription>
              This changes the name in Clara for every connected client. Project locations are not
              affected.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label
              htmlFor={`space-name-${space.id}`}
              variant="caption"
              className="block font-medium text-foreground"
            >
              Space name
            </Label>
            <Input
              id={`space-name-${space.id}`}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder={spaceLabel(space)}
              autoFocus
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim() || rename.isPending}>
              {rename.isPending && <SpinnerIcon className="size-4 animate-spin" />}
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
