import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router'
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
import { Input } from '@clara/ui/components/input'
import { Label } from '@clara/ui/components/label'
import { useCreateSpace } from '@/features/spaces/use-spaces'
import { settingsSpacePath } from '@/lib/routes'
import { FolderPlusIcon, SpinnerIcon } from '@phosphor-icons/react'

export function AddSpaceDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const navigate = useNavigate()
  const create = useCreateSpace()
  const [name, setName] = useState('')

  useEffect(() => {
    if (open) {
      setName('')
      create.reset()
    }
  }, [open])

  const submit = () => {
    const trimmed = name.trim()
    if (!trimmed) return
    create.mutate(
      { name: trimmed },
      {
        onSuccess: (space) => {
          toast.success(`Created ${trimmed}`)
          onOpenChange(false)
          navigate(settingsSpacePath(space.id))
        },
        onError: (error) => {
          toast.error(error instanceof Error ? error.message : 'Could not create the space')
        },
      }
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FolderPlusIcon className="size-4" /> New space
          </DialogTitle>
          <DialogDescription>
            A space is a container. Add one or more projects after creating it.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          <Label htmlFor="new-space-name">Name</Label>
          <Input
            id="new-space-name"
            value={name}
            autoFocus
            placeholder="My space"
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') submit()
            }}
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={create.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!name.trim() || create.isPending}>
            {create.isPending && <SpinnerIcon className="size-4 animate-spin" />}
            Create space
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
