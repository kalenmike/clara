import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, ArrowsClockwiseIcon, CircleNotchIcon } from '@phosphor-icons/react'
import { toast } from 'sonner'
import type { ClaraCaseDetail, ClaraCaseThread, ClaraSpace } from '@clara/api-contract'
import { ActivityHeader } from '@/components/activity/activity-header'
import { CaseActions } from '@/components/cases/case-actions'
import { CaseConfirmDialog } from '@/components/cases/case-confirm-dialog'
import { CaseDetailHeader } from '@/components/cases/case-detail-header'
import { CaseLogsSection } from '@/components/cases/case-logs-section'
import { CaseThreadPickerDialog } from '@/components/cases/case-thread-picker-dialog'
import { CaseThreadsSection } from '@/components/cases/case-threads-section'
import { CaseDetailSkeleton, CaseErrorState } from '@/components/cases/case-states'
import { FullWindowShell } from '@/components/layout/full-window-shell'
import { Button } from '@clara/ui/components/button'
import { caseThreadRemoveWarning } from '@/features/cases/case-presentation'
import {
  useAddCaseThreads,
  useCase,
  useCreateCaseLog,
  useRemoveCaseLog,
  useRemoveCaseThread,
  useUpdateCase,
  useUpdateCaseLog,
} from '@/features/cases/use-cases'
import { spaceLabel } from '@/features/spaces/space-list'
import { useSpace } from '@/features/spaces/use-spaces'
import { errorMessage } from '@/lib/errors'
import { ConnectedProviders } from '@/providers/connected-providers'

export function CaseDetailPage() {
  return (
    <FullWindowShell>
      <ConnectedProviders>
        <div className="min-h-0 flex-1">
          <CaseDetailScreen />
        </div>
      </ConnectedProviders>
    </FullWindowShell>
  )
}

function CaseDetailScreen() {
  const { caseID } = useParams()
  const navigate = useNavigate()
  const query = useCase(caseID)
  const detail = query.data
  const { space } = useSpace(detail?.case.spaceID)
  const pending = query.isLoading && !detail
  const failed = query.isError && !detail

  return (
    <ActivityHeader
      active="cases"
      description="Related threads and logs for this Case."
      actions={
        <div className="flex items-center gap-2">
          <Button asChild size="sm" variant="outline">
            <Link to="/activity/cases">
              <ArrowLeftIcon className="size-3.5" />
              Cases
            </Link>
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          >
            {query.isFetching ? (
              <CircleNotchIcon className="size-3.5 animate-spin" />
            ) : (
              <ArrowsClockwiseIcon className="size-3.5" />
            )}
            Refresh
          </Button>
        </div>
      }
    >
      {!caseID ? (
        <CaseErrorState
          message="The route did not name a Case."
          onRetry={() => navigate('/activity/cases')}
        />
      ) : pending ? (
        <CaseDetailSkeleton />
      ) : failed ? (
        <CaseErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : !detail ? (
        <CaseErrorState
          message="This Case is no longer available."
          onRetry={() => navigate('/activity/cases')}
        />
      ) : (
        <div className="space-y-4">
          {query.isError && (
            <div className="rounded-lg border border-dashed px-4 py-3 text-xs text-muted-foreground">
              Could not refresh this Case. Showing the last result.{' '}
              <button className="underline" onClick={() => void query.refetch()}>
                Retry
              </button>
            </div>
          )}
          <CaseDetailView
            detail={detail}
            space={space}
            onDeleted={() => navigate('/activity/cases')}
          />
        </div>
      )}
    </ActivityHeader>
  )
}

function CaseDetailView({
  detail,
  space,
  onDeleted,
}: {
  detail: ClaraCaseDetail
  space?: ClaraSpace | null
  onDeleted: () => void
}) {
  const caseID = detail.case.id
  const archived = detail.case.archivedAt !== undefined
  const update = useUpdateCase()
  const addThreads = useAddCaseThreads()
  const removeThread = useRemoveCaseThread()
  const createLog = useCreateCaseLog()
  const updateLog = useUpdateCaseLog()
  const removeLog = useRemoveCaseLog()
  const [pickerOpen, setPickerOpen] = useState(false)
  const [removingThread, setRemovingThread] = useState<ClaraCaseThread | null>(null)

  return (
    <div className="space-y-6">
      <CaseDetailHeader
        detail={detail}
        spaceName={space ? spaceLabel(space) : undefined}
        pending={update.isPending}
        error={update.error ? errorMessage(update.error) : undefined}
        onSave={(input) =>
          update.mutate(
            { caseID, ...input },
            {
              onSuccess: () => toast.success('Case saved'),
              onError: (cause) =>
                toast.error('Could not save the Case', { description: errorMessage(cause) }),
            }
          )
        }
      />

      <CaseActions detail={detail} onDeleted={onDeleted} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <CaseThreadsSection
          threads={detail.threads}
          spaceID={detail.case.spaceID}
          readOnly={archived}
          onAdd={() => setPickerOpen(true)}
          onRemove={(thread) => {
            removeThread.reset()
            setRemovingThread(thread)
          }}
        />

        <CaseLogsSection
          logs={detail.logs}
          spaceID={detail.case.spaceID}
          readOnly={archived}
          onAdd={async (input) => {
            await createLog.mutateAsync({ caseID, ...input })
            toast.success('Log entry added')
          }}
          onUpdate={async (logID, input) => {
            await updateLog.mutateAsync({ caseID, logID, ...input })
            toast.success('Log entry saved')
          }}
          onDelete={async (logID) => {
            await removeLog.mutateAsync({ caseID, logID })
            toast.success('Log entry deleted')
          }}
        />
      </div>

      {!archived && (
        <CaseThreadPickerDialog
          open={pickerOpen}
          onOpenChange={setPickerOpen}
          spaceID={detail.case.spaceID}
          space={space}
          existingThreads={detail.threads}
          pending={addThreads.isPending}
          error={addThreads.error ? errorMessage(addThreads.error) : undefined}
          onAdd={(threads) =>
            addThreads.mutate(
              { caseID, threads },
              {
                onSuccess: () => {
                  toast.success(threads.length === 1 ? 'Thread linked' : 'Threads linked')
                  setPickerOpen(false)
                },
              }
            )
          }
        />
      )}

      <CaseConfirmDialog
        open={removingThread !== null}
        title="Remove thread from Case?"
        description={caseThreadRemoveWarning(removingThread?.title ?? '')}
        confirmLabel="Remove thread"
        destructive
        pending={removeThread.isPending}
        error={removeThread.error ? errorMessage(removeThread.error) : undefined}
        onOpenChange={(open) => {
          if (!open && !removeThread.isPending) {
            setRemovingThread(null)
            removeThread.reset()
          }
        }}
        onConfirm={() => {
          if (!removingThread) return
          removeThread.mutate(
            {
              caseID,
              thread: {
                harnessID: removingThread.harnessID,
                threadID: removingThread.threadID,
              },
            },
            {
              onSuccess: () => {
                toast.success('Thread removed from Case')
                setRemovingThread(null)
              },
            }
          )
        }}
      />
    </div>
  )
}
