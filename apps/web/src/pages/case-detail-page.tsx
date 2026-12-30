import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router'
import { ArrowsClockwiseIcon } from '@phosphor-icons/react'
import { toast } from '@clara/ui/components/sonner'
import type {
  ClaraCaseDetail,
  ClaraCaseThread,
  ClaraCaseUpdateBody,
  ClaraSpace,
} from '@clara/api-contract'
import { CaseActions } from '@/components/cases/case-actions'
import { CasesBreadcrumb } from '@/components/cases/cases-breadcrumb'
import { CaseConfirmDialog } from '@/components/cases/case-confirm-dialog'
import { CaseDetailHeader } from '@/components/cases/case-detail-header'
import { CaseLogsSection } from '@/components/cases/case-logs-section'
import { CaseThreadPickerDialog } from '@/components/cases/case-thread-picker-dialog'
import { CaseThreadsSection } from '@/components/cases/case-threads-section'
import { CaseDetailSkeleton, CaseErrorState } from '@/components/cases/case-states'
import { FullWindowShell } from '@/components/layout/full-window-shell'
import { PageShell } from '@/components/layout/page-shell'
import { Button } from '@clara/ui/components/button'
import { Text } from '@clara/ui/components/typography'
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
  const location = useLocation()
  const query = useCase(caseID)
  const detail = query.data
  const { space } = useSpace(detail?.case.spaceID)
  const pending = query.isLoading && !detail
  const failed = query.isError && !detail
  const caseName = detail ? detail.case.name.trim() || 'Untitled case' : undefined

  return (
    <PageShell
      breadcrumb={<CasesBreadcrumb caseName={caseName} />}
      actions={
        <Button
          variant="outline"
          size="icon"
          onClick={() => void query.refetch()}
          disabled={query.isFetching}
          aria-label="Refresh case"
          title="Refresh case"
        >
          <ArrowsClockwiseIcon className={query.isFetching ? 'size-4 animate-spin' : 'size-4'} />
        </Button>
      }
    >
      {!caseID ? (
        <CaseErrorState
          message="The route did not name a Case."
          onRetry={() => navigate('/activity/cases', { state: location.state })}
        />
      ) : pending ? (
        <CaseDetailSkeleton />
      ) : failed ? (
        <CaseErrorState message={errorMessage(query.error)} onRetry={() => void query.refetch()} />
      ) : !detail ? (
        <CaseErrorState
          message="This Case is no longer available."
          onRetry={() => navigate('/activity/cases', { state: location.state })}
        />
      ) : (
        <div className="space-y-4">
          {query.isError && (
            <Text
              as="div"
              variant="caption"
              tone="muted"
              className="rounded-popover border border-dashed px-4 py-3"
            >
              Could not refresh this Case. Showing the last result.{' '}
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0 underline"
                onClick={() => void query.refetch()}
              >
                Retry
              </Button>
            </Text>
          )}
          <CaseDetailView
            detail={detail}
            space={space}
            onDeleted={() => navigate('/activity/cases', { state: location.state })}
          />
        </div>
      )}
    </PageShell>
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
  const [editing, setEditing] = useState(false)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [removingThread, setRemovingThread] = useState<ClaraCaseThread | null>(null)

  useEffect(() => {
    setEditing(false)
  }, [caseID])

  const save = async (input: ClaraCaseUpdateBody) => {
    try {
      await update.mutateAsync({ caseID, ...input })
      setEditing(false)
      toast.success('Case saved')
    } catch (cause) {
      toast.error('Could not save the Case', { description: errorMessage(cause) })
    }
  }

  return (
    <div className="space-y-6">
      <CaseDetailHeader
        detail={detail}
        spaceName={space ? spaceLabel(space) : undefined}
        editing={editing}
        pending={update.isPending}
        error={update.error ? errorMessage(update.error) : undefined}
        onSave={(input) => {
          void save(input)
        }}
        onCancelEdit={() => {
          update.reset()
          setEditing(false)
        }}
        actions={
          <CaseActions
            detail={detail}
            onDeleted={onDeleted}
            onEdit={
              !archived && !editing
                ? () => {
                    update.reset()
                    setEditing(true)
                  }
                : undefined
            }
          />
        }
      />

      <div className="space-y-6">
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
