import { useState } from 'react'
import { ArchiveIcon, ArrowCounterClockwiseIcon, TrashIcon } from '@phosphor-icons/react'
import { toast } from 'sonner'
import type { ClaraCaseDetail } from '@clara/api-contract'
import { CaseConfirmDialog } from '@/components/cases/case-confirm-dialog'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import { caseArchiveNotice, caseDeleteNotice } from '@/features/cases/case-presentation'
import { useArchiveCase, useDeleteCase, useUnarchiveCase } from '@/features/cases/use-cases'
import { errorMessage } from '@/lib/errors'

type ConfirmKind = 'archive' | 'delete' | null

/** Archive, restore, and delete controls for one Case. */
export function CaseActions({
  detail,
  onDeleted,
}: {
  detail: ClaraCaseDetail
  onDeleted: () => void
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
    <Card className="py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">Actions</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 px-4">
        <p className="text-xs text-muted-foreground">
          {archived
            ? 'Archived Cases are read-only. Restore to edit, or delete the Case. Archiving and deleting never modify linked threads.'
            : 'Archiving and deleting a Case never modify its linked threads.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {archived ? (
            <Button size="sm" variant="outline" onClick={restore} disabled={busy}>
              <ArrowCounterClockwiseIcon className="size-3.5" />
              Restore Case
            </Button>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => openDialog('archive')}
              disabled={busy}
            >
              <ArchiveIcon className="size-3.5" />
              Archive Case
            </Button>
          )}
          <Button
            size="sm"
            variant="destructive"
            onClick={() => openDialog('delete')}
            disabled={busy}
          >
            <TrashIcon className="size-3.5" />
            Delete Case
          </Button>
        </div>

        {actionError && (
          <p className="break-words text-xs text-destructive">{errorMessage(actionError)}</p>
        )}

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
      </CardContent>
    </Card>
  )
}
