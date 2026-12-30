import { useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { ArrowsClockwiseIcon, BriefcaseIcon, PlusIcon } from '@phosphor-icons/react'
import type { ClaraCaseDetail, ClaraCaseView } from '@clara/api-contract'
import { CaseListCard } from '@/components/cases/case-list-card'
import { NewCaseDialog } from '@/components/cases/new-case-dialog'
import { CaseEmptyState, CaseErrorState, CaseListSkeleton } from '@/components/cases/case-states'
import { FullWindowShell } from '@/components/layout/full-window-shell'
import { PageShell } from '@/components/layout/page-shell'
import { Button } from '@clara/ui/components/button'
import { Tabs, TabsList, TabsTrigger } from '@clara/ui/components/tabs'
import { Text } from '@clara/ui/components/typography'
import {
  caseDetailPath,
  caseEmptyDescription,
  caseEmptyTitle,
  DEFAULT_CASE_VIEW,
  sortCases,
} from '@/features/cases/case-presentation'
import { useCases } from '@/features/cases/use-cases'
import { resolveActiveSpace } from '@/features/spaces/active-space'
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
  const navigate = useNavigate()
  const location = useLocation()
  const spacesQuery = useSpaces()
  const archivedQuery = useArchivedSpaces()
  const spaces = useMemo(
    () => [...(spacesQuery.data ?? []), ...(archivedQuery.data ?? [])],
    [archivedQuery.data, spacesQuery.data]
  )
  const space = useMemo(() => resolveActiveSpace(spaces, undefined, readLastSpace()), [spaces])
  const [view, setView] = useState<ClaraCaseView>(DEFAULT_CASE_VIEW)
  const [createOpen, setCreateOpen] = useState(false)

  const casesQuery = useCases(space?.id ?? null, view, Boolean(space))
  const cases = useMemo(() => sortCases(casesQuery.data?.data ?? []), [casesQuery.data])
  const pending =
    spacesQuery.isLoading ||
    archivedQuery.isLoading ||
    (casesQuery.isLoading && casesQuery.data === undefined)
  const initialError = casesQuery.isError && cases.length === 0
  const description = space
    ? `Cases collect related threads and logs in ${spaceLabel(space)}.`
    : 'Choose a Space from the sidebar to see and create its Cases.'

  return (
    <PageShell
      title="Cases"
      eyebrow={
        <>
          <BriefcaseIcon className="size-3.5" />
          <span>Space</span>
        </>
      }
      description={description}
      actions={
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            onClick={() => setCreateOpen(true)}
            disabled={!space}
            title={!space ? 'Choose a Space from the sidebar first.' : undefined}
          >
            <PlusIcon className="size-3.5" />
            New case
          </Button>
          <Button
            variant="outline"
            size="icon"
            onClick={() => void casesQuery.refetch()}
            disabled={casesQuery.isFetching || !space}
            aria-label="Refresh cases"
            title="Refresh cases"
          >
            <ArrowsClockwiseIcon
              className={casesQuery.isFetching ? 'size-4 animate-spin' : 'size-4'}
            />
          </Button>
        </div>
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs
          value={view}
          onValueChange={(value) => {
            if (value === 'open' || value === 'archived') setView(value)
          }}
        >
          <TabsList aria-label="Case views">
            <TabsTrigger value="open">Open</TabsTrigger>
            <TabsTrigger value="archived">Archived</TabsTrigger>
          </TabsList>
        </Tabs>
        <Text as="span" variant="caption" tone="muted">
          {cases.length === 1 ? '1 Case' : `${cases.length} Cases`}
        </Text>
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
            <Text
              as="div"
              variant="caption"
              tone="muted"
              className="rounded-popover border border-dashed px-4 py-3"
            >
              Could not refresh Cases. Showing the last result.{' '}
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0 underline"
                onClick={() => void casesQuery.refetch()}
              >
                Retry
              </Button>
            </Text>
          )}

          {cases.length === 0 ? (
            <CaseEmptyState
              title={caseEmptyTitle(Boolean(space), view)}
              description={caseEmptyDescription(Boolean(space), view)}
              action={
                !space ? (
                  <Button asChild size="sm" variant="outline">
                    <Link to={SETTINGS_SPACES_PATH} state={location.state}>
                      Browse spaces
                    </Link>
                  </Button>
                ) : view === 'archived' ? (
                  <Button size="sm" variant="outline" onClick={() => setView('open')}>
                    View open Cases
                  </Button>
                ) : (
                  <Button size="sm" onClick={() => setCreateOpen(true)}>
                    <PlusIcon className="size-3.5" />
                    New case
                  </Button>
                )
              }
            />
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {cases.map((item) => (
                <CaseListCard key={item.id} item={item} />
              ))}
            </div>
          )}

          {cases.length > 0 && (
            <Text as="p" variant="caption" tone="muted">
              Updated {formatRelativeTime(casesQuery.dataUpdatedAt)}
            </Text>
          )}
        </>
      )}

      <NewCaseDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        space={space}
        onCreated={(detail: ClaraCaseDetail) =>
          navigate(caseDetailPath(detail.case.id), { state: location.state })
        }
      />
    </PageShell>
  )
}
