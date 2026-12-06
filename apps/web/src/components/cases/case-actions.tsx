import { useState } from 'react'
import {
  ArchiveIcon,
  CircleNotchIcon,
  ArrowsClockwiseIcon,
  SparkleIcon,
  TrashIcon,
} from '@phosphor-icons/react'
import { toast } from 'sonner'
import type { ClaraCaseDetail } from '@clara/api-contract'
import { CaseActionDialog, type CaseActionKind } from '@/components/cases/case-action-dialog'
import { Button } from '@clara/ui/components/button'
import { Card, CardContent, CardHeader, CardTitle } from '@clara/ui/components/card'
import {
  caseActionVisibility,
  caseDeleteWarning,
  caseStepErrors,
} from '@/features/cases/case-presentation'
import {
  useCloseCase,
  useDeleteCase,
  useRefreshCasePlans,
  useReopenCase,
  useRequestCasePlanUpdate,
} from '@/features/cases/use-cases'
import { errorMessage } from '@/lib/errors'

/** Lifecycle controls for one Case, with confirmation for every destructive action. */
export function CaseActions({
  detail,
  onDeleted,
}: {
  detail: ClaraCaseDetail
  onDeleted: () => void
}) {
  const caseID = detail.case.id
  const threadID = detail.case.threadID
  const visibility = caseActionVisibility(detail)
  const [dialog, setDialog] = useState<CaseActionKind | null>(null)
  const [instruction, setInstruction] = useState('')
  const refresh = useRefreshCasePlans(caseID)
  const close = useCloseCase(caseID)
  const reopen = useReopenCase(caseID)
  const remove = useDeleteCase(caseID)
  const planRequest = useRequestCasePlanUpdate(caseID)

  const busy =
    refresh.isPending ||
    close.isPending ||
    reopen.isPending ||
    remove.isPending ||
    planRequest.isPending
  const stepErrors = caseStepErrors(detail.steps)
  const actionError =
    close.error ?? reopen.error ?? remove.error ?? planRequest.error ?? refresh.error

  const openDialog = (kind: CaseActionKind) => {
    close.reset()
    reopen.reset()
    remove.reset()
    planRequest.reset()
    setInstruction('')
    setDialog(kind)
  }

  const refreshPlans = () => {
    refresh.mutate(threadID, {
      onSuccess: () => toast.success('Plan refreshed'),
      onError: (cause) =>
        toast.error('Could not refresh the plan', { description: errorMessage(cause) }),
    })
  }

  const confirm = () => {
    if (!dialog) return
    const done = (message: string) => {
      toast.success(message)
      setDialog(null)
      setInstruction('')
    }
    if (dialog === 'close') {
      close.mutate(undefined, {
        onSuccess: () => done('Case closed'),
        onError: showError('Could not close the Case'),
      })
      return
    }
    if (dialog === 'reopen') {
      reopen.mutate(undefined, {
        onSuccess: () => done('Case reopened'),
        onError: showError('Could not reopen the Case'),
      })
      return
    }
    if (dialog === 'delete') {
      remove.mutate(undefined, {
        onSuccess: () => {
          done('Case deleted')
          onDeleted()
        },
        onError: showError('Could not delete the Case'),
      })
      return
    }
    if (!threadID) return
    planRequest.mutate(
      { threadID, instruction },
      {
        onSuccess: () => done('Plan update requested'),
        onError: showError('Could not request a plan update'),
      }
    )
  }

  const copy = dialogCopy(dialog, detail)
  const dialogError = dialogErrorFor(dialog, { close, reopen, remove, planRequest })
  const dialogPending = dialogPendingFor(dialog, { close, reopen, remove, planRequest })

  return (
    <Card className="py-4">
      <CardHeader className="px-4">
        <CardTitle className="text-sm">Actions</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 px-4">
        {!visibility.lifecycle && (
          <p className="text-xs text-muted-foreground">
            This Case has no primary thread yet. Start a thread from the Case header to track work.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {visibility.plans && (
            <>
              <Button size="sm" variant="outline" onClick={refreshPlans} disabled={busy}>
                {refresh.isPending ? (
                  <CircleNotchIcon className="size-3.5 animate-spin" />
                ) : (
                  <ArrowsClockwiseIcon className="size-3.5" />
                )}
                Refresh plans
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() => openDialog('request-plan')}
                disabled={busy || detail.case.status === 'closed'}
              >
                <SparkleIcon className="size-3.5" />
                Request plan update
              </Button>
            </>
          )}
          {visibility.lifecycle &&
            (detail.case.status === 'closed' ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() => openDialog('reopen')}
                disabled={busy}
              >
                <ArchiveIcon className="size-3.5" />
                Reopen Case
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => openDialog('close')}
                disabled={busy}
              >
                <ArchiveIcon className="size-3.5" />
                Close Case
              </Button>
            ))}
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

        {stepErrors.length > 0 && (
          <div className="rounded-lg border border-dashed px-3 py-2 text-[11px] text-amber-600 dark:text-amber-400">
            <p className="font-medium">The hub reported partial failures for these Case steps.</p>
            <ul className="mt-1 space-y-0.5">
              {stepErrors.map((item) => (
                <li key={item.step} className="break-words">
                  {item.step}: {item.error}
                </li>
              ))}
            </ul>
          </div>
        )}

        <CaseActionDialog
          kind={dialog}
          open={dialog !== null}
          title={copy.title}
          description={copy.description}
          pending={dialogPending}
          error={dialogError}
          instruction={instruction}
          onInstructionChange={setInstruction}
          onOpenChange={(open) => {
            if (!open) {
              setDialog(null)
              setInstruction('')
            }
          }}
          onConfirm={confirm}
        />
      </CardContent>
    </Card>
  )
}

type CaseMutations = {
  close: ReturnType<typeof useCloseCase>
  reopen: ReturnType<typeof useReopenCase>
  remove: ReturnType<typeof useDeleteCase>
  planRequest: ReturnType<typeof useRequestCasePlanUpdate>
}

function dialogCopy(kind: CaseActionKind | null, detail: ClaraCaseDetail) {
  const title = detail.case.title.trim() || 'this Case'
  const count = detail.threads.length
  switch (kind) {
    case 'close':
      return {
        title: 'Close this Case?',
        description: `Closing archives the primary thread and ${
          count > 1 ? `all ${count} linked threads` : 'the linked thread'
        }. You can reopen the Case while the primary thread exists.`,
      }
    case 'reopen':
      return {
        title: 'Reopen this Case?',
        description: `Reopening restores ${title} and resumes Case updates.`,
      }
    case 'delete':
      return {
        title: 'Delete this Case?',
        description: caseDeleteWarning(detail.case.title, count),
      }
    case 'request-plan':
      return {
        title: 'Request a plan update?',
        description: `Ask the hub to update the plan for "${title}" using the primary thread.`,
      }
    default:
      return { title: '', description: '' }
  }
}

function dialogErrorFor(kind: CaseActionKind | null, mutations: CaseMutations): string | undefined {
  const error =
    kind === 'close'
      ? mutations.close.error
      : kind === 'reopen'
        ? mutations.reopen.error
        : kind === 'delete'
          ? mutations.remove.error
          : kind === 'request-plan'
            ? mutations.planRequest.error
            : null
  return error ? errorMessage(error) : undefined
}

function dialogPendingFor(kind: CaseActionKind | null, mutations: CaseMutations): boolean {
  if (kind === 'close') return mutations.close.isPending
  if (kind === 'reopen') return mutations.reopen.isPending
  if (kind === 'delete') return mutations.remove.isPending
  if (kind === 'request-plan') return mutations.planRequest.isPending
  return false
}

function showError(message: string) {
  return (cause: unknown) => toast.error(message, { description: errorMessage(cause) })
}
