import { useState } from 'react'
import {
  ArchiveIcon,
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
import { caseArchiveNotice, caseDeleteNotice } from '@/features/cases/case-presentation'
import { useArchiveCase, useDeleteCase, useUnarchiveCase } from '@/features/cases/use-cases'
import { errorMessage } from '@/lib/errors'

type ConfirmKind = 'archive' | 'delete' | null

/** Edit, archive, restore, and delete controls for one Case. */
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
  const archived = detail.case.archivedAt !== undefined
  const [dialog, setDialog] = useState<ConfirmKind>(null)
  const archive = useArchiveCase()
  const unarchive = useUnarchiveCase()
  const remove = useDeleteCase()

  const busy = archive.isPending || unarchive.isPending || remove.isPending
  const actionError =
    dialog === 'archive' ? archive.error : dialog === 'delete' ? remove.error : unarchive.error
  const name = detail.case.name.trim() || 'Untitled case'

  const openDialog = (kind: ConfirmKind) => {
    archive.reset()
    unarchive.reset()
    remove.reset()
    setDialog(kind)
  }

  const restore = () => {
    unarchive.mutate(
      { caseID },
      {
        onSuccess: () => toast.success('Case restored'),
        onError: (cause) =>
          toast.error('Could not restore the Case', { description: errorMessage(cause) }),
      }
    )
  }

  const confirm = () => {
    if (dialog === 'archive') {
      archive.mutate(
        { caseID },
        {
          onSuccess: () => {
            toast.success('Case archived')
            setDialog(null)
          },
          onError: (cause) =>
            toast.error('Could not archive the Case', { description: errorMessage(cause) }),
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
          {archived ? (
            <DropdownMenuItem onSelect={restore} disabled={busy}>
              <ArrowCounterClockwiseIcon className="size-3.5" /> Restore Case
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem onSelect={() => openDialog('archive')} disabled={busy}>
              <ArchiveIcon className="size-3.5" /> Archive Case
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
        title={dialog === 'delete' ? 'Delete this Case?' : 'Archive this Case?'}
        description={
          dialog === 'delete'
            ? caseDeleteNotice(detail.case.name)
            : caseArchiveNotice(detail.case.name)
        }
        confirmLabel={dialog === 'delete' ? 'Delete Case' : 'Archive Case'}
        destructive={dialog === 'delete'}
        pending={dialog === 'delete' ? remove.isPending : archive.isPending}
        error={actionError ? errorMessage(actionError) : undefined}
        onOpenChange={(open) => {
          if (!open) setDialog(null)
        }}
        onConfirm={confirm}
      />
    </>
  )
}
