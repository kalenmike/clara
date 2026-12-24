import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, CircleNotchIcon, ArrowsClockwiseIcon } from '@phosphor-icons/react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import type {
  ClaraCaseDetail,
  ClaraProject,
  ClaraProjectLocation,
  ClaraSpace,
} from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { ActivityHeader } from '@/components/activity/activity-header'
import { CaseActions } from '@/components/cases/case-actions'
import { CaseDetailHeader } from '@/components/cases/case-detail-header'
import { CaseNotesEditor } from '@/components/cases/case-notes-editor'
import { CasePrimaryPlan } from '@/components/cases/case-primary-plan'
import { CaseRevisionTimeline } from '@/components/cases/case-revision-timeline'
import { CaseSteps } from '@/components/cases/case-steps'
import { CaseSubthreads } from '@/components/cases/case-subthreads'
import { CaseSummarySections } from '@/components/cases/case-summary-sections'
import { CaseDetailSkeleton, CaseErrorState } from '@/components/cases/case-states'
import type { HarnessModelSelection } from '@/components/chat/harness-model-dialog'
import { NewThreadModelDialog } from '@/components/chat/new-thread-model-dialog'
import { FullWindowShell } from '@/components/layout/full-window-shell'
import { Button } from '@clara/ui/components/button'
import { caseStartThreadOptions, caseStartableLocations } from '@/features/cases/case-start'
import { useCase, useUpdateCaseNotes } from '@/features/cases/use-cases'
import { projectLabel, projectLocations } from '@/features/projects/project-locations'
import { spaceLabel } from '@/features/spaces/space-list'
import { useArchivedSpaces, useHarnesses, useSpaces } from '@/features/spaces/use-spaces'
import { useStartThread } from '@/features/threads/use-start-thread'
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
  const spacesQuery = useSpaces()
  const archivedQuery = useArchivedSpaces()
  const spaces = useMemo(
    () => [...(spacesQuery.data ?? []), ...(archivedQuery.data ?? [])],
    [archivedQuery.data, spacesQuery.data]
  )
  const detail = query.data
  const space = detail?.case.spaceID
    ? spaces.find((item) => item.id === detail.case.spaceID)
    : undefined
  const project =
    detail?.case.projectID && space
      ? space.projects.find((item) => item.id === detail.case.projectID)
      : undefined
  const pending = query.isLoading && !detail
  const failed = query.isError && !detail

  return (
    <ActivityHeader
      active="cases"
      description="Intent, current work, plans, notes, and revisions for this Case."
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
            project={project}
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
  project,
  onDeleted,
}: {
  detail: ClaraCaseDetail
  space?: ClaraSpace
  project?: ClaraProject
  onDeleted: () => void
}) {
  const notes = useUpdateCaseNotes(detail.case.id)
  const queryClient = useQueryClient()
  const harnessesQuery = useHarnesses()
  const [pickerOpen, setPickerOpen] = useState(false)
  const startable = useMemo(() => caseStartableLocations(project), [project])
  const linked = useMemo(() => projectLocations(project), [project])
  const preferred = startable[0]
  const { startThread, pending: startingThread } = useStartThread({
    spaceID: detail.case.spaceID ?? space?.id,
    space,
    location: detail.case.threadID ? null : preferred,
  })

  const start = async (location: ClaraProjectLocation, selection?: HarnessModelSelection) => {
    const thread = await startThread(
      location,
      caseStartThreadOptions(
        detail,
        selection ? { id: selection.modelID, providerID: selection.providerID } : undefined
      )
    )
    if (!thread) {
      toast.error('Could not start the thread', {
        description: 'Check that a project location is online, then try again.',
      })
      return
    }
    void queryClient.invalidateQueries({ queryKey: queryKeys.case(detail.case.id) })
    void queryClient.invalidateQueries({ queryKey: queryKeys.casesRoot })
  }

  const requestStart = () => {
    if (startable.length === 0) {
      toast.error('No startable location', {
        description:
          'Add a project location and make sure its harness is online before starting this Case.',
      })
      return
    }
    if (startable.length === 1) {
      void start(startable[0])
      return
    }
    setPickerOpen(true)
  }

  return (
    <div className="space-y-6">
      <CaseDetailHeader
        detail={detail}
        spaceName={space ? spaceLabel(space) : undefined}
        projectName={project ? projectLabel(project) : undefined}
        onStartThread={requestStart}
        startThreadPending={startingThread}
      />

      {detail.case.summaryError && (
        <div className="rounded-lg border border-dashed px-4 py-3 text-xs text-amber-600 dark:text-amber-400">
          Summary issue: {detail.case.summaryError}
        </div>
      )}

      <CaseActions detail={detail} onDeleted={onDeleted} />
      <CaseSummarySections detail={detail} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="min-w-0 space-y-6">
          <CasePrimaryPlan detail={detail} />
          <CaseSubthreads detail={detail} />
          <CaseRevisionTimeline
            revisions={detail.revisions}
            caseID={detail.case.id}
            harnessID={detail.case.harnessID}
          />
        </div>
        <aside className="min-w-0 space-y-6">
          <CaseNotesEditor
            notes={detail.notes}
            pending={notes.isPending}
            error={notes.error ? errorMessage(notes.error) : undefined}
            onSave={(value) =>
              notes.mutate(value, {
                onSuccess: () => toast.success('Notes saved'),
                onError: (cause) =>
                  toast.error('Could not save notes', { description: errorMessage(cause) }),
              })
            }
          />
          <CaseSteps steps={detail.steps} />
        </aside>
      </div>

      <NewThreadModelDialog
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        directory={preferred ? (preferred.canonical ?? preferred.directory) : ''}
        locations={linked}
        harnesses={harnessesQuery.data ?? []}
        title="Start a thread for this Case"
        description="Choose a harness and model. The Case notes become unsent composer text."
        onStart={(location, selection) => {
          setPickerOpen(false)
          void start(location, selection)
        }}
      />
    </div>
  )
}
