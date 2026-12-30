import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router'
import type { ClaraRunningHarness, ClaraRunningTool, ClaraSpace } from '@clara/api-contract'
import { FullWindowShell } from '@/components/layout/full-window-shell'
import { PageShell } from '@/components/layout/page-shell'
import { RunningDeviceList } from '@/components/running/running-device-list'
import {
  RunningLocalNoDevice,
  RunningLocalUnavailable,
  RunningLocalUnavailableNotice,
  RunningThreadsUnavailable,
} from '@/components/running/running-machine-states'
import { RunningToolRow } from '@/components/running/running-tool-row'
import { Badge } from '@clara/ui/components/badge'
import { Button } from '@clara/ui/components/button'
import { Card } from '@clara/ui/components/card'
import { Skeleton } from '@clara/ui/components/skeleton'
import { Heading, List, Text, TextLink } from '@clara/ui/components/typography'
import {
  runningEmptyCopy,
  runningErrorTitle,
  runningLoadingLabel,
  runningNoDevicesCopy,
  runningPageDescription,
  runningPartialHarnessWarning,
  runningRefreshErrorText,
} from '@/features/running/running-copy'
import {
  runningToolContext,
  selectRunningTools,
  type RunningDevice,
  type RunningMachineScope,
  type RunningView,
} from '@/features/running/running-tools'
import { useLocalMachine } from '@/features/running/use-local-machine'
import { useRunningTools } from '@/features/running/use-running-tools'
import { addActiveSpace } from '@/features/spaces/active-spaces'
import { lastChatEntryPath } from '@/features/spaces/active-thread'
import { resolveActiveSpace } from '@/features/spaces/active-space'
import { useActiveSpaces } from '@/features/spaces/use-active-spaces'
import { useArchivedSpaces, useSpaces } from '@/features/spaces/use-spaces'
import { errorMessage } from '@/lib/errors'
import { formatRelativeTime } from '@/lib/format'
import { SETTINGS_SPACES_PATH } from '@/lib/routes'
import { readLastSpace } from '@/lib/storage'
import { ConnectedProviders } from '@/providers/connected-providers'
import { ArrowsClockwiseIcon, SpinnerIcon, TerminalWindowIcon } from '@phosphor-icons/react'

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
  const localMachine = useLocalMachine(runningQuery.data)
  const [scope, setScope] = useState<RunningMachineScope>('local')
  const [view, setView] = useState<RunningView>('commands')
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
  const localHostname = localMachine.status === 'ready' ? localMachine.hostname : undefined
  const selection = useMemo(
    () =>
      selectRunningTools(response, {
        scope,
        view,
        ...(localHostname ? { localHostname } : {}),
      }),
    [localHostname, response, scope, view]
  )
  const hasHiddenTools = view === 'commands' && selection.hasNonShellTools
  const visibleRowCount =
    view === 'threads'
      ? selection.threads.length
      : selection.active.length + selection.waiting.length
  const failingHarnesses = harnesses.filter(
    (harness) => harness.online && !harness.ok && harness.message
  )
  const pending = spacesQuery.isLoading || archivedQuery.isLoading
  const initialError = runningQuery.isError && tools.length === 0
  const checkingLocal = localMachine.status === 'loading'
  const contentLoading = checkingLocal || (runningQuery.isLoading && response === undefined)

  const showCounts =
    !pending &&
    !contentLoading &&
    !initialError &&
    !(view === 'threads' && !selection.threadsAvailable)
  const description = runningPageDescription(view, scope)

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
      {pending || currentSpace ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <ScopeToggle scope={scope} onScope={setScope} />
            <ViewToggle view={view} onView={setView} />
          </div>
          {showCounts ? (
            <Text
              as="div"
              variant="caption"
              tone="muted"
              className="flex items-center gap-2 tabular-nums"
            >
              <span>{selection.counts.running} running</span>
              {selection.counts.waiting > 0 ? (
                <Badge variant="outline">{selection.counts.waiting} waiting</Badge>
              ) : null}
            </Text>
          ) : null}
        </div>
      ) : null}

      {pending ? (
        <RunningSkeleton label={runningLoadingLabel(view, scope, checkingLocal)} />
      ) : !currentSpace ? (
        <NoSpaces />
      ) : initialError ? (
        <RunningError
          title={runningErrorTitle(view, scope)}
          message={errorMessage(runningQuery.error)}
          onRetry={() => void runningQuery.refetch()}
        />
      ) : (
        <>
          {runningQuery.isError && (
            <Text
              as="div"
              variant="caption"
              tone="muted"
              className="rounded-popover border border-dashed px-4 py-3"
            >
              {runningRefreshErrorText(view)}{' '}
              <Button
                type="button"
                variant="link"
                size="sm"
                className="h-auto p-0 underline"
                onClick={() => void runningQuery.refetch()}
              >
                Retry
              </Button>
            </Text>
          )}

          {failingHarnesses.length > 0 && (
            <Text
              as="div"
              variant="caption"
              tone="muted"
              className="rounded-popover border border-dashed px-4 py-3"
            >
              {runningPartialHarnessWarning(
                view,
                failingHarnesses.map((harness) => harness.label)
              )}
            </Text>
          )}

          {contentLoading ? (
            <RunningSkeleton label={runningLoadingLabel(view, scope, checkingLocal)} />
          ) : scope === 'local' && localMachine.status === 'unavailable' ? (
            <RunningLocalUnavailable onShowRemote={() => setScope('remote')} />
          ) : (
            <>
              {scope === 'all' && localMachine.status === 'unavailable' ? (
                <RunningLocalUnavailableNotice />
              ) : null}

              {view !== 'threads' && selection.waiting.length > 0 && (
                <WaitingSection
                  tools={selection.waiting}
                  harnesses={harnesses}
                  spacesByID={spacesByID}
                  deviceByHarnessID={selection.deviceByHarnessID}
                  includeDeviceName={scope !== 'local'}
                  now={now}
                />
              )}

              {view === 'threads' && !selection.threadsAvailable ? (
                <RunningThreadsUnavailable />
              ) : selection.devices.length === 0 ? (
                scope === 'local' ? (
                  <RunningLocalNoDevice
                    hostname={localMachine.status === 'ready' ? localMachine.hostname : ''}
                    onShowRemote={() => setScope('remote')}
                  />
                ) : (
                  <RunningEmpty
                    scope={scope}
                    view={view}
                    hasHiddenTools={false}
                    noDevices
                    onShowTools={() => setView('tools')}
                  />
                )
              ) : (
                <>
                  <RunningDeviceList
                    view={view}
                    devices={selection.devices}
                    tools={selection.active}
                    threads={selection.threads}
                    deviceByHarnessID={selection.deviceByHarnessID}
                    harnesses={harnesses}
                    spacesByID={spacesByID}
                    now={now}
                    showEmptyText={selection.devices.length > 1}
                  />
                  {visibleRowCount === 0 ? (
                    <RunningEmpty
                      scope={scope}
                      view={view}
                      hasHiddenTools={hasHiddenTools}
                      onShowTools={() => setView('tools')}
                    />
                  ) : null}
                </>
              )}

              {response && visibleRowCount > 0 && (
                <Text as="p" variant="caption" tone="muted">
                  Updated {formatRelativeTime(runningQuery.dataUpdatedAt)}
                </Text>
              )}
            </>
          )}
        </>
      )}
    </PageShell>
  )
}

function ScopeToggle({
  scope,
  onScope,
}: {
  scope: RunningMachineScope
  onScope: (scope: RunningMachineScope) => void
}) {
  const options: Array<{ value: RunningMachineScope; label: string }> = [
    { value: 'local', label: 'Local' },
    { value: 'remote', label: 'Remote' },
    { value: 'all', label: 'All' },
  ]
  return (
    <div
      role="group"
      aria-label="Running scope"
      className="inline-flex rounded-control border p-0.5"
    >
      {options.map((option) => (
        <Button
          key={option.value}
          type="button"
          size="sm"
          variant={scope === option.value ? 'secondary' : 'ghost'}
          className="h-7 px-2.5"
          aria-pressed={scope === option.value}
          onClick={() => onScope(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  )
}

function ViewToggle({ view, onView }: { view: RunningView; onView: (view: RunningView) => void }) {
  const options: Array<{ value: RunningView; label: string }> = [
    { value: 'commands', label: 'Commands' },
    { value: 'tools', label: 'All tools' },
    { value: 'threads', label: 'Threads' },
  ]
  return (
    <div
      role="group"
      aria-label="Running view"
      className="inline-flex rounded-control border p-0.5"
    >
      {options.map((option) => (
        <Button
          key={option.value}
          type="button"
          size="sm"
          variant={view === option.value ? 'secondary' : 'ghost'}
          className="h-7 px-2.5"
          aria-pressed={view === option.value}
          onClick={() => onView(option.value)}
        >
          {option.label}
        </Button>
      ))}
    </div>
  )
}

function WaitingSection({
  tools,
  harnesses,
  spacesByID,
  deviceByHarnessID,
  includeDeviceName,
  now,
}: {
  tools: readonly ClaraRunningTool[]
  harnesses: readonly ClaraRunningHarness[]
  spacesByID: ReadonlyMap<string, ClaraSpace>
  deviceByHarnessID: ReadonlyMap<string, RunningDevice>
  includeDeviceName: boolean
  now: number
}) {
  return (
    <section aria-label="Waiting for you" className="space-y-2">
      <div>
        <Heading level={2} variant="body" className="font-semibold tracking-tight">
          Waiting for you
        </Heading>
        <Text as="p" variant="caption" tone="muted" className="mt-0.5">
          These calls need your approval.
        </Text>
      </div>
      <Card className="gap-0 overflow-hidden py-0">
        <List plain className="divide-y">
          {tools.map((tool) => {
            const deviceName = includeDeviceName
              ? deviceByHarnessID.get(tool.harnessID)?.hostname
              : undefined
            return (
              <RunningToolRow
                key={`${tool.thread.id}:${tool.id}`}
                tool={tool}
                harnesses={harnesses}
                now={now}
                context={runningToolContext(tool, spacesByID, deviceName)}
              />
            )
          })}
        </List>
      </Card>
    </section>
  )
}

function RunningEmpty({
  scope,
  view,
  hasHiddenTools,
  onShowTools,
  noDevices = false,
}: {
  scope: RunningMachineScope
  view: RunningView
  hasHiddenTools: boolean
  onShowTools: () => void
  noDevices?: boolean
}) {
  const copy =
    noDevices && scope !== 'local'
      ? runningNoDevicesCopy(scope)
      : runningEmptyCopy(view, scope, hasHiddenTools)
  return (
    <div className="flex flex-col items-center justify-center rounded-popover border border-dashed p-12 text-center">
      <TerminalWindowIcon className="size-6 text-muted-foreground" />
      <Heading level={2} variant="body" className="mt-3 font-semibold tracking-normal">
        {copy.title}
      </Heading>
      <Text as="p" variant="caption" tone="muted" className="mt-1 max-w-md">
        {copy.description}
      </Text>
      {hasHiddenTools ? (
        <Button size="sm" variant="outline" className="mt-4" onClick={onShowTools}>
          Show all tools
        </Button>
      ) : null}
    </div>
  )
}

function NoSpaces() {
  const location = useLocation()
  return (
    <div className="flex flex-col items-center justify-center rounded-popover border border-dashed p-12 text-center">
      <TerminalWindowIcon className="size-6 text-muted-foreground" />
      <Heading level={2} variant="body" className="mt-3 font-semibold tracking-normal">
        No Spaces yet
      </Heading>
      <Text as="p" variant="caption" tone="muted" className="mt-1 max-w-md">
        Open a Space from Chat to see the commands running in its Projects.
      </Text>
      <Button asChild size="sm" variant="outline" className="mt-4">
        <Link to={lastChatEntryPath()}>Go to Chat</Link>
      </Button>
      <Text as="span" variant="caption" className="mt-2">
        <TextLink asChild variant="quiet" className="text-muted-foreground underline-offset-2">
          <Link to={SETTINGS_SPACES_PATH} state={location.state}>
            Manage Spaces
          </Link>
        </TextLink>
      </Text>
    </div>
  )
}

/** Device cards for every loading phase, so the page keeps its shape. */
function RunningSkeleton({ label }: { label: string }) {
  return (
    <div role="status" className="space-y-5">
      <span className="sr-only">{label}</span>
      {Array.from({ length: 2 }).map((_, index) => (
        <Card key={index} aria-hidden="true" className="gap-0 overflow-hidden py-0">
          <div className="space-y-3 px-4 py-3">
            <Skeleton className="h-5 w-40" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-full" />
          </div>
          <div className="space-y-2 border-t px-4 py-3">
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-3 w-1/3" />
          </div>
        </Card>
      ))}
    </div>
  )
}

function RunningError({
  title,
  message,
  onRetry,
}: {
  title: string
  message: string
  onRetry: () => void
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-popover border border-dashed p-12 text-center">
      <Heading level={2} variant="body" className="font-semibold tracking-normal">
        {title}
      </Heading>
      <Text as="p" variant="caption" tone="muted" className="mt-1 max-w-md">
        {message}
      </Text>
      <Button size="sm" variant="outline" className="mt-4" onClick={onRetry}>
        Retry
      </Button>
    </div>
  )
}
