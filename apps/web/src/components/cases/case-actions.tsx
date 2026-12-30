import { useState } from 'react'
import {
  CheckCircleIcon,
  ArrowCounterClockwiseIcon,
  DotsThreeOutlineIcon,
  PencilIcon,
  TrashIcon,
} from '@phosphor-icons/react'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraCaseDetail } from '@clara/api-contract'
import { CaseConfirmDialog } from '@/components/cases/case-confirm-dialog'
import { Button } from '@clara/ui/components/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@clara/ui/components/dropdown-menu'
import { caseCloseNotice, caseDeleteNotice } from '@/features/cases/case-presentation'
import { useCloseCase, useDeleteCase, useReopenCase } from '@/features/cases/use-cases'
import { errorMessage } from '@/lib/errors'

type ConfirmKind = 'close' | 'delete' | null

/** Edit, close, reopen, and delete controls for one Case. */
export function CaseActions({
  detail,
  onDeleted,
  onEdit,
}: {
  detail: ClaraCaseDetail
  onDeleted: () => void
  onEdit?: () => void
}) {
  const caseID = detail.case.id
  const closed = detail.case.closedAt !== undefined
  const [dialog, setDialog] = useState<ConfirmKind>(null)
  const close = useCloseCase()
  const reopen = useReopenCase()
  const remove = useDeleteCase()

  const busy = close.isPending || reopen.isPending || remove.isPending
  const actionError =
    dialog === 'close' ? close.error : dialog === 'delete' ? remove.error : reopen.error
  const name = detail.case.name.trim() || 'Untitled case'

  const openDialog = (kind: ConfirmKind) => {
    close.reset()
    reopen.reset()
    remove.reset()
    setDialog(kind)
  }

  const reopenCase = () => {
    reopen.mutate(
      { caseID },
      {
        onSuccess: () => toast.success('Case reopened'),
        onError: (cause) =>
          toast.error('Could not reopen the Case', { description: errorMessage(cause) }),
      }
    )
  }

  const confirm = () => {
    if (dialog === 'close') {
      close.mutate(
        { caseID },
        {
          onSuccess: () => {
            toast.success('Case closed')
            setDialog(null)
          },
          onError: (cause) =>
            toast.error('Could not close the Case', { description: errorMessage(cause) }),
        }
      )
      return
    }
    if (dialog === 'delete') {
      remove.mutate(
        { caseID },
        {
          onSuccess: () => {
            toast.success('Case deleted')
            setDialog(null)
            onDeleted()
          },
          onError: (cause) =>
            toast.error('Could not delete the Case', { description: errorMessage(cause) }),
        }
      )
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            className="size-8 text-muted-foreground"
            disabled={busy}
            aria-label={`Actions for ${name}`}
          >
            <DotsThreeOutlineIcon className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {onEdit && (
            <DropdownMenuItem onSelect={onEdit}>
              <PencilIcon className="size-3.5" /> Edit details
            </DropdownMenuItem>
          )}
          {closed ? (
            <DropdownMenuItem onSelect={reopenCase} disabled={busy}>
              <ArrowCounterClockwiseIcon className="size-3.5" /> Reopen Case
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => openDialog('close')} disabled={busy}>
              <CheckCircleIcon className="size-3.5" /> Close Case
            </DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            variant="destructive"
            onSelect={() => openDialog('delete')}
            disabled={busy}
          >
            <TrashIcon className="size-3.5" /> Delete Case
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <CaseConfirmDialog
        open={dialog !== null}
        title={dialog === 'delete' ? 'Delete this Case?' : 'Close this Case?'}
        description={
          dialog === 'delete'
            ? caseDeleteNotice(detail.case.name)
            : caseCloseNotice(detail.case.name)
        }
        confirmLabel={dialog === 'delete' ? 'Delete Case' : 'Close Case'}
        destructive={dialog === 'delete'}
        pending={dialog === 'delete' ? remove.isPending : close.isPending}
        error={actionError ? errorMessage(actionError) : undefined}
        onOpenChange={(open) => {
          if (!open) setDialog(null)
        }}
        onConfirm={confirm}
      />
    </>
  )
}
