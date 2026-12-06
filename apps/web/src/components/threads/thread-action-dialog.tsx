import { useRef, type ComponentProps } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { Button } from '@clara/ui/components/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@clara/ui/components/dialog'
import { threadActionDialogCopy } from '@/features/threads/thread-action-copy'
import type { ThreadAction } from '@/features/threads/thread-action'
import { SpinnerIcon } from '@phosphor-icons/react'

export function ThreadActionDialog({
  action,
  open,
  threads,
  pending,
  onOpenChange,
  onCancel,
  onConfirm,
  onCloseAutoFocus,
}: {
  action: ThreadAction
  open: boolean
  threads: readonly ClaraThread[]
  pending: boolean
  onOpenChange: (open: boolean) => void
  onCancel: () => void
  onConfirm: () => void
  onCloseAutoFocus?: ComponentProps<typeof DialogContent>['onCloseAutoFocus']
}) {
  const cancelRef = useRef<HTMLButtonElement>(null)
  const count = threads.length
  const copy = threadActionDialogCopy(action, count)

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
              {pending && <SpinnerIcon className="size-3.5 animate-spin" />}
              {pending ? copy.pendingLabel : copy.confirmLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  )
}
