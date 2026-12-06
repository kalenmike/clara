import { useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router'
import { ArrowLeftIcon, CircleNotchIcon, ArrowsClockwiseIcon } from '@phosphor-icons/react'
import { toast } from 'sonner'
import type { ClaraCaseDetail } from '@clara/api-contract'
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
import { FullWindowShell } from '@/components/layout/full-window-shell'
import { Button } from '@clara/ui/components/button'
import { useCase, useUpdateCaseNotes } from '@/features/cases/use-cases'
import { projectLabel } from '@/features/projects/project-locations'
import { spaceLabel } from '@/features/spaces/space-list'
import { useArchivedSpaces, useSpaces } from '@/features/spaces/use-spaces'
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
            spaceName={space ? spaceLabel(space) : undefined}
            projectName={project ? projectLabel(project) : undefined}
            onDeleted={() => navigate('/activity/cases')}
          />
        </div>
      )}
    </ActivityHeader>
  )
}

function CaseDetailView({
  detail,
  spaceName,
  projectName,
  onDeleted,
}: {
  detail: ClaraCaseDetail
  spaceName?: string
  projectName?: string
  onDeleted: () => void
}) {
  const notes = useUpdateCaseNotes(detail.case.id)

  return (
    <div className="space-y-6">
      <CaseDetailHeader detail={detail} spaceName={spaceName} projectName={projectName} />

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
          <CaseRevisionTimeline revisions={detail.revisions} />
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
    </div>
  )
}
