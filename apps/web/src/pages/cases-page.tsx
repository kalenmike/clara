import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { CircleNotchIcon, ArrowsClockwiseIcon, PlusIcon } from '@phosphor-icons/react'
import type { ClaraProject } from '@clara/api-contract'
import { ActivityHeader } from '@/components/activity/activity-header'
import { CaseFilters } from '@/components/cases/case-filters'
import { CaseListCard } from '@/components/cases/case-list-card'
import { NewCaseDialog } from '@/components/cases/new-case-dialog'
import { CaseEmptyState, CaseErrorState, CaseListSkeleton } from '@/components/cases/case-states'
import { FullWindowShell } from '@/components/layout/full-window-shell'
import { Button } from '@clara/ui/components/button'
import {
  caseEmptyDescription,
  caseStatusLabel,
  isAllCaseStatuses,
  sortCases,
  type CaseStatusFilter,
} from '@/features/cases/case-presentation'
import { useCases } from '@/features/cases/use-cases'
import { resolveActiveSpace } from '@/features/spaces/active-space'
import { projectLabel } from '@/features/projects/project-locations'
import { spaceLabel } from '@/features/spaces/space-list'
import { useArchivedSpaces, useSpaces } from '@/features/spaces/use-spaces'
import { errorMessage } from '@/lib/errors'
import { formatRelativeTime } from '@/lib/format'
import { SETTINGS_SPACES_PATH, settingsSpacePath } from '@/lib/routes'
import { readCasesStatusFilter, readLastSpace, saveCasesStatusFilter } from '@/lib/storage'
import { ConnectedProviders } from '@/providers/connected-providers'

export function CasesPage() {
  return (
    <FullWindowShell>
      <ConnectedProviders>
        <div className="min-h-0 flex-1">
          <CasesScreen />
        </div>
      </ConnectedProviders>
    </FullWindowShell>
  )
}

function CasesScreen() {
  const spacesQuery = useSpaces()
  const archivedQuery = useArchivedSpaces()
  const spaces = useMemo(
    () => [...(spacesQuery.data ?? []), ...(archivedQuery.data ?? [])],
    [archivedQuery.data, spacesQuery.data]
  )
  const space = useMemo(() => resolveActiveSpace(spaces, undefined, readLastSpace()), [spaces])
  const [status, setStatus] = useState<CaseStatusFilter>(() => readCasesStatusFilter())
  const [createOpen, setCreateOpen] = useState(false)

  const casesQuery = useCases(space?.id ?? null, status, Boolean(space))
  const cases = useMemo(() => sortCases(casesQuery.data ?? []), [casesQuery.data])
  const projectByID = useMemo(
    () => new Map<string, ClaraProject>((space?.projects ?? []).map((item) => [item.id, item])),
    [space]
  )

  const pending =
    spacesQuery.isLoading ||
    archivedQuery.isLoading ||
    (casesQuery.isLoading && casesQuery.data === undefined)
  const initialError = casesQuery.isError && cases.length === 0
  const description = space
    ? `Cases track what each primary thread is, where it stands, and how it ended in ${spaceLabel(space)}.`
    : 'Choose a Space from the sidebar to see and create its Cases.'
  const canCreate = Boolean(space && space.projects.length > 0)
  const createGuidance = !space
    ? 'Choose a Space from the sidebar first.'
    : space.projects.length === 0
      ? 'Add a project to this Space first.'
      : undefined

  const updateStatus = (next: CaseStatusFilter) => {
    setStatus(next)
    saveCasesStatusFilter(next)
  }

  const emptyTitle = isAllCaseStatuses(status)
    ? 'No Cases yet'
    : status.length === 1
      ? `No ${caseStatusLabel(status[0])} Cases`
      : 'No Cases match this filter'

  return (
    <ActivityHeader
      active="cases"
      description={description}
      actions={
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            onClick={() => setCreateOpen(true)}
            disabled={!canCreate}
            title={createGuidance}
          >
            <PlusIcon className="size-3.5" />
            New case
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void casesQuery.refetch()}
            disabled={casesQuery.isFetching || !space}
          >
            {casesQuery.isFetching ? (
              <CircleNotchIcon className="size-3.5 animate-spin" />
            ) : (
              <ArrowsClockwiseIcon className="size-3.5" />
            )}
            Refresh
          </Button>
        </div>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CaseFilters status={status} onStatusChange={updateStatus} />
        <span className="text-[11px] text-muted-foreground">
          {cases.length === 1 ? '1 Case' : `${cases.length} Cases`}
        </span>
      </div>

      {pending ? (
        <CaseListSkeleton />
      ) : initialError ? (
        <CaseErrorState
          message={errorMessage(casesQuery.error)}
          onRetry={() => void casesQuery.refetch()}
        />
      ) : (
        <>
          {casesQuery.isError && (
            <div className="rounded-lg border border-dashed px-4 py-3 text-xs text-muted-foreground">
              Could not refresh Cases. Showing the last result.{' '}
              <button className="underline" onClick={() => void casesQuery.refetch()}>
                Retry
              </button>
            </div>
          )}

          {cases.length === 0 ? (
            <CaseEmptyState
              title={emptyTitle}
              description={caseEmptyDescription(Boolean(space))}
              action={
                !space ? (
                  <Button asChild size="sm" variant="outline">
                    <Link to={SETTINGS_SPACES_PATH}>Browse spaces</Link>
                  </Button>
                ) : space.projects.length === 0 ? (
                  <Button asChild size="sm" variant="outline">
                    <Link to={settingsSpacePath(space.id)}>Add a project</Link>
                  </Button>
                ) : (
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button size="sm" onClick={() => setCreateOpen(true)}>
                      <PlusIcon className="size-3.5" />
                      New case
                    </Button>
                    <Button asChild size="sm" variant="outline">
                      <Link to="/">Start a thread</Link>
                    </Button>
                  </div>
                )
              }
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {cases.map((item) => (
                <CaseListCard
                  key={item.id}
                  item={item}
                  spaceName={space ? spaceLabel(space) : undefined}
                  projectName={
                    item.projectID ? labelForProject(projectByID.get(item.projectID)) : undefined
                  }
                />
              ))}
            </div>
          )}

          {cases.length > 0 && (
            <p className="text-[11px] text-muted-foreground">
              Updated {formatRelativeTime(casesQuery.dataUpdatedAt)}
            </p>
          )}
        </>
      )}

      <NewCaseDialog open={createOpen} onOpenChange={setCreateOpen} space={space} />
    </ActivityHeader>
  )
}

function labelForProject(project: ClaraProject | undefined): string | undefined {
  return project ? projectLabel(project) : undefined
}
