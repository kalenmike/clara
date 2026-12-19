import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import type { ClaraRunningHarness, ClaraRunningTool, ClaraSpace } from '@clara/api-contract'
import { FullWindowShell } from '@/components/layout/full-window-shell'
import { PageShell } from '@/components/layout/page-shell'
import { RunningToolGroups } from '@/components/running/running-tool-groups'
import { RunningToolRow } from '@/components/running/running-tool-row'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Card } from '@clara/ui/components/card'
import { Skeleton } from '@clara/ui/components/skeleton'
import { projectLabel } from '@/features/projects/project-locations'
import {
  confirmedHarnessIDs,
  groupRunningTools,
  selectRunningTools,
} from '@/features/running/running-tools'
import { useRunningTools } from '@/features/running/use-running-tools'
import { addActiveSpace } from '@/features/spaces/active-spaces'
import { resolveActiveSpace } from '@/features/spaces/active-space'
import { spaceLabel } from '@/features/spaces/space-list'
import { useActiveSpaces } from '@/features/spaces/use-active-spaces'
import { useArchivedSpaces, useSpaces } from '@/features/spaces/use-spaces'
import { errorMessage } from '@/lib/errors'
import { formatRelativeTime } from '@/lib/format'
import { SETTINGS_SPACES_PATH } from '@/lib/routes'
import { readLastSpace } from '@/lib/storage'
import { ConnectedProviders } from '@/providers/connected-providers'
import { ArrowsClockwiseIcon, SpinnerIcon, TerminalWindowIcon } from '@phosphor-icons/react'

type Scope = 'pinned' | 'space'

export function RunningPage() {
  return (
    <FullWindowShell>
      <ConnectedProviders>
        <div className="min-h-0 flex-1">
          <RunningScreen />
        </div>
      </ConnectedProviders>
    </FullWindowShell>
  )
}

function RunningScreen() {
  const spacesQuery = useSpaces()
  const archivedQuery = useArchivedSpaces()
  const spaces = useMemo(
    () => [...(spacesQuery.data ?? []), ...(archivedQuery.data ?? [])],
    [archivedQuery.data, spacesQuery.data]
  )
  const currentSpace = useMemo(
    () => resolveActiveSpace(spaces, undefined, readLastSpace()),
    [spaces]
  )
  const { spaceIDs: activeSpaceIDs } = useActiveSpaces(
    spaces,
    currentSpace?.id ?? null,
    spacesQuery.isSuccess
  )
  const pinnedSpaceIDs = useMemo(
    () => (currentSpace ? addActiveSpace(activeSpaceIDs, currentSpace.id) : activeSpaceIDs),
    [activeSpaceIDs, currentSpace]
  )
  const runningQuery = useRunningTools(pinnedSpaceIDs, spacesQuery.isSuccess)
  const [scope, setScope] = useState<Scope>('pinned')
  const [includeTools, setIncludeTools] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(timer)
  }, [])

  const response = runningQuery.data
  const tools = useMemo(() => response?.data ?? [], [response])
  const harnesses = useMemo(() => response?.harnesses ?? [], [response])
  const spacesByID = useMemo(
    () => new Map<string, ClaraSpace>(spaces.map((space) => [space.id, space] as const)),
    [spaces]
  )
  const scopeSpaceID = scope === 'space' ? currentSpace?.id : undefined
  const selection = useMemo(
    () => selectRunningTools(tools, { spaceID: scopeSpaceID, includeTools }),
    [includeTools, scopeSpaceID, tools]
  )
  const groups = useMemo(
    () => groupRunningTools(selection.active, scopeSpaceID ? [scopeSpaceID] : pinnedSpaceIDs),
    [pinnedSpaceIDs, scopeSpaceID, selection.active]
  )
  const live = useMemo(() => confirmedHarnessIDs(harnesses), [harnesses])
  const visibleCommandCount = selection.active.filter(
    (tool) => tool.kind === 'command' && live.has(tool.harnessID)
  ).length
  const hasHiddenTools =
    !includeTools &&
    tools.some(
      (tool) => tool.kind === 'tool' && (!scopeSpaceID || tool.thread.spaceID === scopeSpaceID)
    )
  const failingHarnesses = harnesses.filter(
    (harness) => harness.online && !harness.ok && harness.message
  )
  const offlineHarnesses = harnesses.filter((harness) => !harness.online)
  const pending = spacesQuery.isLoading || archivedQuery.isLoading
  const initialError = runningQuery.isError && tools.length === 0

  const description =
    scope === 'space' && currentSpace
      ? `Live commands and tool calls in ${spaceLabel(currentSpace)}.`
      : 'Live commands and tool calls in your pinned Spaces.'

  return (
    <PageShell
      title="Running"
      description={description}
      actions={
        <Button
          variant="outline"
          size="sm"
          onClick={() => runningQuery.refresh.mutate()}
          disabled={
            pinnedSpaceIDs.length === 0 || runningQuery.isFetching || runningQuery.refresh.isPending
          }
        >
          {runningQuery.isFetching || runningQuery.refresh.isPending ? (
            <SpinnerIcon className="size-3.5 animate-spin" />
          ) : (
            <ArrowsClockwiseIcon className="size-3.5" />
          )}
          Refresh
        </Button>
      }
    >
      {pending ? (
        <RunningSkeleton />
      ) : !currentSpace ? (
        <NoSpaces />
      ) : initialError ? (
        <RunningError
          message={errorMessage(runningQuery.error)}
          onRetry={() => void runningQuery.refetch()}
        />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <ScopeToggle
                scope={scope}
                currentLabel={spaceLabel(currentSpace)}
                onScope={setScope}
              />
              <ToolToggle includeTools={includeTools} onTools={setIncludeTools} />
            </div>
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Badge variant="secondary" className="tabular-nums">
                {visibleCommandCount} running
              </Badge>
              {selection.waiting.length > 0 ? (
                <Badge variant="outline" className="tabular-nums">
                  {selection.waiting.length} waiting
                </Badge>
              ) : null}
            </div>
          </div>

          {runningQuery.isError && (
            <div className="rounded-lg border border-dashed px-4 py-3 text-xs text-muted-foreground">
              Could not refresh running activity. Showing the last result.{' '}
              <button className="underline" onClick={() => void runningQuery.refetch()}>
                Retry
              </button>
            </div>
          )}

          {failingHarnesses.length > 0 && (
            <div className="rounded-lg border border-dashed px-4 py-3 text-xs text-muted-foreground">
              Some running activity could not be refreshed:{' '}
              {failingHarnesses.map((harness) => harness.label).join(', ')}. Live events still
              apply; rows from these harnesses may be incomplete.
            </div>
          )}

          {selection.waiting.length > 0 && (
            <WaitingSection
              tools={selection.waiting}
              harnesses={harnesses}
              spacesByID={spacesByID}
              now={now}
            />
          )}

          {selection.active.length > 0 ? (
            <RunningToolGroups
              groups={groups}
              spacesByID={spacesByID}
              harnesses={harnesses}
              now={now}
            />
          ) : (
            <RunningEmpty
              scope={scope}
              hasHiddenTools={hasHiddenTools}
              onShowTools={() => setIncludeTools(true)}
              waiting={selection.waiting.length > 0}
            />
          )}

          {offlineHarnesses.length > 0 && (
            <p className="text-[11px] text-muted-foreground">
              Offline harnesses: {offlineHarnesses.map((harness) => harness.label).join(', ')}. Rows
              from an offline harness are marked last known.
            </p>
          )}

          {response && (selection.active.length > 0 || selection.waiting.length > 0) && (
            <p className="text-[11px] text-muted-foreground">
              Updated {formatRelativeTime(runningQuery.dataUpdatedAt)}
            </p>
          )}
        </>
      )}
    </PageShell>
  )
}

function ScopeToggle({
  scope,
  currentLabel,
  onScope,
}: {
  scope: Scope
  currentLabel: string
  onScope: (scope: Scope) => void
}) {
  const options: Array<{ value: Scope; label: string; title?: string }> = [
    { value: 'pinned', label: 'Pinned Spaces' },
    { value: 'space', label: 'This Space', title: currentLabel },
  ]
  return (
    <div role="group" aria-label="Running scope" className="inline-flex rounded-md border p-0.5">
      {options.map((option) => (
        <Button
          key={option.value}
          type="button"
          size="sm"
          variant={scope === option.value ? 'secondary' : 'ghost'}
          className="h-7 px-2.5 text-xs"
          aria-pressed={scope === option.value}
          title={option.title}
          onClick={() => onScope(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  )
}

function ToolToggle({
  includeTools,
  onTools,
}: {
  includeTools: boolean
  onTools: (include: boolean) => void
}) {
  return (
    <div role="group" aria-label="Tool kind" className="inline-flex rounded-md border p-0.5">
      <Button
        type="button"
        size="sm"
        variant={!includeTools ? 'secondary' : 'ghost'}
        className="h-7 px-2.5 text-xs"
        aria-pressed={!includeTools}
        onClick={() => onTools(false)}
      >
        Commands
      </Button>
      <Button
        type="button"
        size="sm"
        variant={includeTools ? 'secondary' : 'ghost'}
        className="h-7 px-2.5 text-xs"
        aria-pressed={includeTools}
        onClick={() => onTools(true)}
      >
        All tools
      </Button>
    </div>
  )
}

function WaitingSection({
  tools,
  harnesses,
  spacesByID,
  now,
}: {
  tools: readonly ClaraRunningTool[]
  harnesses: readonly ClaraRunningHarness[]
  spacesByID: ReadonlyMap<string, ClaraSpace>
  now: number
}) {
  return (
    <section aria-label="Waiting for you" className="space-y-2">
      <div>
        <h2 className="text-sm font-semibold tracking-tight">Waiting for you</h2>
        <p className="mt-0.5 text-xs text-muted-foreground">
          Approvals pause these calls, so they are not running yet.
        </p>
      </div>
      <Card className="gap-0 overflow-hidden py-0">
        <ul className="divide-y">
          {tools.map((tool) => (
            <RunningToolRow
              key={`${tool.thread.id}:${tool.id}`}
              tool={tool}
              harnesses={harnesses}
              now={now}
              context={toolContext(tool, spacesByID)}
            />
          ))}
        </ul>
      </Card>
    </section>
  )
}

function toolContext(
  tool: ClaraRunningTool,
  spacesByID: ReadonlyMap<string, ClaraSpace>
): string | undefined {
  const spaceID = tool.thread.spaceID
  const space = spaceID ? spacesByID.get(spaceID) : undefined
  const project = space?.projects.find((item) => item.id === tool.thread.projectID)
  const parts = [
    space ? spaceLabel(space) : undefined,
    project ? projectLabel(project) : undefined,
  ].filter((part): part is string => Boolean(part))
  return parts.length > 0 ? parts.join(' · ') : undefined
}

function RunningEmpty({
  scope,
  hasHiddenTools,
  onShowTools,
  waiting,
}: {
  scope: Scope
  hasHiddenTools: boolean
  onShowTools: () => void
  waiting: boolean
}) {
  if (waiting) return null
  const location = scope === 'space' ? 'this Space' : 'your pinned Spaces'
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
      <TerminalWindowIcon className="size-6 text-muted-foreground" />
      <h2 className="mt-3 text-sm font-semibold">
        {hasHiddenTools ? 'No commands are running' : 'Nothing is running'}
      </h2>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">
        {hasHiddenTools
          ? `Other tools are active in ${location}.`
          : `Commands and tool calls appear here while they run in ${location}.`}
      </p>
      {hasHiddenTools ? (
        <Button size="sm" variant="outline" className="mt-4" onClick={onShowTools}>
          Show all tools
        </Button>
      ) : null}
    </div>
  )
}

function NoSpaces() {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
      <TerminalWindowIcon className="size-6 text-muted-foreground" />
      <h2 className="mt-3 text-sm font-semibold">No Spaces yet</h2>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">
        Open a Space from Chat to see the commands running in its Projects.
      </p>
      <Button asChild size="sm" variant="outline" className="mt-4">
        <Link to="/">Go to Chat</Link>
      </Button>
      <Link
        to={SETTINGS_SPACES_PATH}
        className="mt-2 text-[11px] text-muted-foreground underline-offset-2 hover:underline"
      >
        Manage Spaces
      </Link>
    </div>
  )
}

function RunningSkeleton() {
  return (
    <div className="space-y-4">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-28 w-full" />
      <Skeleton className="h-28 w-full" />
    </div>
  )
}

function RunningError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed p-12 text-center">
      <h2 className="text-sm font-semibold">Running activity could not be loaded</h2>
      <p className="mt-1 max-w-md text-xs text-muted-foreground">{message}</p>
      <Button size="sm" variant="outline" className="mt-4" onClick={onRetry}>
        Retry
      </Button>
    </div>
  )
}
