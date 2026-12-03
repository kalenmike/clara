import { useRef, type ComponentProps } from 'react'
import type { ClaraSession } from '@clara/api-contract'
import { Loader2 } from 'lucide-react'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { sessionActionDialogCopy } from '@/features/sessions/session-action-copy'
import type { SessionAction } from '@/features/sessions/session-action'
import { useSessionWording } from '@/features/sessions/use-wording'

export function SessionActionDialog({
  action,
  open,
  sessions,
  pending,
  onOpenChange,
  onCancel,
  onConfirm,
  onCloseAutoFocus,
}: {
  action: SessionAction
  open: boolean
  sessions: readonly ClaraSession[]
  pending: boolean
  onOpenChange: (open: boolean) => void
  onCancel: () => void
  onConfirm: () => void
  onCloseAutoFocus?: ComponentProps<typeof DialogContent>['onCloseAutoFocus']
}) {
  const { lowerSingular, lowerPlural } = useSessionWording()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const count = sessions.length
  const copy = sessionActionDialogCopy(action, count, { lowerSingular, lowerPlural })

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && pending) return
        onOpenChange(next)
      }}
    >
      {count > 0 && (
        <DialogContent
          showCloseButton={!pending}
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            cancelRef.current?.focus()
          }}
          onCloseAutoFocus={onCloseAutoFocus}
          onEscapeKeyDown={(event) => {
            if (pending) event.preventDefault()
          }}
          onPointerDownOutside={(event) => {
            if (pending) event.preventDefault()
          }}
          onInteractOutside={(event) => {
            if (pending) event.preventDefault()
          }}
        >
          <DialogHeader>
            <DialogTitle>{copy.title}</DialogTitle>
            <DialogDescription>{copy.description}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button ref={cancelRef} variant="outline" onClick={onCancel} disabled={pending}>
              Cancel
            </Button>
            <Button
              variant={copy.destructive ? 'destructive' : 'default'}
              onClick={onConfirm}
              disabled={pending}
              aria-label={copy.confirmLabel}
            >
              {pending && <Loader2 className="size-3.5 animate-spin" />}
              {pending ? copy.pendingLabel : copy.confirmLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  )
}
