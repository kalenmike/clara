import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { CircleNotchIcon, ArrowsClockwiseIcon } from '@phosphor-icons/react'
import type { ClaraProject, ClaraSpace } from '@clara/api-contract'
import { ActivityHeader } from '@/components/activity/activity-header'
import { CaseFilters, ALL_SPACES } from '@/components/cases/case-filters'
import { CaseListCard } from '@/components/cases/case-list-card'
import { CaseEmptyState, CaseErrorState, CaseListSkeleton } from '@/components/cases/case-states'
import { FullWindowShell } from '@/components/layout/full-window-shell'
import { Button } from '@clara/ui/components/button'
import {
  caseEmptyDescription,
  DEFAULT_CASE_STATUS_FILTER,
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
import { SETTINGS_SPACES_PATH } from '@/lib/routes'
import { readLastSpace } from '@/lib/storage'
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
  const spaces = useMemo(() => spacesQuery.data ?? [], [spacesQuery.data])
  const resolutionSpaces = useMemo(
    () => [...spaces, ...(archivedQuery.data ?? [])],
    [archivedQuery.data, spaces]
  )
  const space = useMemo(
    () => resolveActiveSpace(resolutionSpaces, undefined, readLastSpace()),
    [resolutionSpaces]
  )
  const [spaceFilter, setSpaceFilter] = useState<string | undefined>(undefined)
  const [status, setStatus] = useState<CaseStatusFilter>(DEFAULT_CASE_STATUS_FILTER)

  const effectiveSpaceID = spaceFilter === ALL_SPACES ? null : (spaceFilter ?? space?.id ?? null)
  const selectedSpace = useMemo(
    () =>
      effectiveSpaceID
        ? (resolutionSpaces.find((item) => item.id === effectiveSpaceID) ?? null)
        : null,
    [effectiveSpaceID, resolutionSpaces]
  )
  const casesQuery = useCases(effectiveSpaceID, status)
  const cases = useMemo(() => sortCases(casesQuery.data ?? []), [casesQuery.data])
  const spaceByID = useMemo(
    () => new Map<string, ClaraSpace>(resolutionSpaces.map((item) => [item.id, item])),
    [resolutionSpaces]
  )
  const projectByID = useMemo(() => {
    const map = new Map<string, ClaraProject>()
    for (const item of resolutionSpaces) {
      for (const project of item.projects) map.set(project.id, project)
    }
    return map
  }, [resolutionSpaces])

  const pending = spacesQuery.isLoading || (casesQuery.isLoading && casesQuery.data === undefined)
  const initialError = casesQuery.isError && cases.length === 0
  const description = selectedSpace
    ? `Cases track what each primary thread is, where it stands, and how it ended in ${spaceLabel(selectedSpace)}.`
    : 'Cases track what each primary thread is, where it stands, and how it ended across every Space.'
  const spaceValue = spaceFilter ?? space?.id ?? ALL_SPACES

  return (
    <ActivityHeader
      active="cases"
      description={description}
      actions={
        <Button
          variant="outline"
          size="sm"
          onClick={() => void casesQuery.refetch()}
          disabled={casesQuery.isFetching}
        >
          {casesQuery.isFetching ? (
            <CircleNotchIcon className="size-3.5 animate-spin" />
          ) : (
            <ArrowsClockwiseIcon className="size-3.5" />
          )}
          Refresh
        </Button>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <CaseFilters
          spaces={resolutionSpaces}
          spaceValue={spaceValue}
          status={status}
          onSpaceChange={setSpaceFilter}
          onStatusChange={setStatus}
        />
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
              title={status === 'all' ? 'No Cases yet' : `No ${status} Cases`}
              description={caseEmptyDescription(resolutionSpaces.length > 0)}
              action={
                resolutionSpaces.length === 0 ? (
                  <Button asChild size="sm" variant="outline">
                    <Link to={SETTINGS_SPACES_PATH}>Browse spaces</Link>
                  </Button>
                ) : (
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button asChild size="sm" variant="outline">
                      <Link to="/hub">Open hub panel</Link>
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
                  spaceName={item.spaceID ? labelForSpace(spaceByID.get(item.spaceID)) : undefined}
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
    </ActivityHeader>
  )
}

function labelForSpace(space: ClaraSpace | undefined): string | undefined {
  return space ? spaceLabel(space) : undefined
}

function labelForProject(project: ClaraProject | undefined): string | undefined {
  return project ? projectLabel(project) : undefined
}
