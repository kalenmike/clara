import { CircleNotchIcon } from '@phosphor-icons/react'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { Textarea } from '@clara/ui/components/textarea'

export type CaseActionKind = 'close' | 'reopen' | 'delete' | 'request-plan'

const CONFIRM_LABEL: Record<CaseActionKind, string> = {
  close: 'Close Case',
  reopen: 'Reopen Case',
  delete: 'Delete Case',
  'request-plan': 'Request update',
}

export function CaseActionDialog({
  kind,
  open,
  title,
  description,
  pending,
  error,
  instruction,
  onInstructionChange,
  onOpenChange,
  onConfirm,
}: {
  kind: CaseActionKind | null
  open: boolean
  title: string
  description: string
  pending: boolean
  error?: string
  instruction: string
  onInstructionChange: (value: string) => void
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && pending) return
        onOpenChange(next)
      }}
    >
      <DialogContent
        showCloseButton={!pending}
        onEscapeKeyDown={(event) => {
          if (pending) event.preventDefault()
        }}
        onPointerDownOutside={(event) => {
          if (pending) event.preventDefault()
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        {kind === 'request-plan' && (
          <Textarea
            aria-label="Plan update instruction"
            value={instruction}
            onChange={(event) => onInstructionChange(event.target.value)}
            placeholder="Optional instruction for the plan update"
            className="min-h-20 text-xs"
            disabled={pending}
          />
        )}

        {error && <p className="break-words text-xs text-destructive">{error}</p>}

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button
            variant={kind === 'delete' ? 'destructive' : 'default'}
            onClick={onConfirm}
            disabled={pending}
          >
            {pending && <CircleNotchIcon className="size-3.5 animate-spin" />}
            {kind ? CONFIRM_LABEL[kind] : 'Confirm'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
